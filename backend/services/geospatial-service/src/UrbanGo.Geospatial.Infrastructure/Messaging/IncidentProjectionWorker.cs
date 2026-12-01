using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using RabbitMQ.Client;
using RabbitMQ.Client.Events;
using UrbanGo.Geospatial.Application;
using UrbanGo.Geospatial.Application.Incidents;
using UrbanGo.Shared.Contracts.Events;

namespace UrbanGo.Geospatial.Infrastructure.Messaging;

internal sealed class IncidentProjectionWorker(IncidentRabbitTopology topology, IncidentRabbitOptions options,
    IServiceScopeFactory scopes, ILogger<IncidentProjectionWorker> logger) : BackgroundService
{
    private const int MaximumAttempts = 4;
    private const int MaximumMessageBytes = 16_384;
    private static readonly JsonSerializerOptions WireJson = new(JsonSerializerDefaults.Web)
    {
        RespectRequiredConstructorParameters = true,
        NumberHandling = System.Text.Json.Serialization.JsonNumberHandling.Strict
    };

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await ConsumeAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception error)
            {
                logger.LogWarning("Consumidor geoespacial desconectado. Tipo: {Type}.", error.GetType().Name);
            }

            await Task.Delay(TimeSpan.FromSeconds(2), stoppingToken);
        }
    }

    private async Task ConsumeAsync(CancellationToken stoppingToken)
    {
        using var session = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
        await using (var scope = scopes.CreateAsyncScope())
        {
            var readiness = scope.ServiceProvider.GetRequiredService<IGeospatialReadiness>();
            if (!await readiness.IsReadyAsync(session.Token))
                return;
        }

        await using var connection = await topology.ConnectAsync(session.Token);
        await using var channel = await connection.CreateChannelAsync(cancellationToken: session.Token);
        var disconnected = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        Task Disconnected()
        {
            disconnected.TrySetResult();
            return Task.CompletedTask;
        }

        connection.ConnectionShutdownAsync += (_, _) => Disconnected();
        channel.ChannelShutdownAsync += (_, _) => Disconnected();
        await topology.DeclareAsync(channel, session.Token);
        await channel.BasicQosAsync(0, 1, global: false, cancellationToken: session.Token);
        var consumer = new AsyncEventingBasicConsumer(channel);
        consumer.UnregisteredAsync += (_, _) => Disconnected();
        consumer.ReceivedAsync += async (_, delivery) =>
        {
            try
            {
                if (await ProcessAsync(delivery, session.Token))
                    await channel.BasicAckAsync(delivery.DeliveryTag, multiple: false, session.Token);
                else
                    await channel.BasicRejectAsync(delivery.DeliveryTag, requeue: false, session.Token);
            }
            catch (OperationCanceledException) when (session.IsCancellationRequested)
            {
                // Closing the channel makes unacknowledged deliveries available again.
            }
            catch (Exception error)
            {
                logger.LogWarning("No se pudo confirmar la entrega geoespacial. Tipo: {Type}.", error.GetType().Name);
                disconnected.TrySetResult();
            }
        };
        await channel.BasicConsumeAsync(options.Queue, autoAck: false, consumer, cancellationToken: session.Token);
        logger.LogInformation("Consumidor geoespacial conectado a {Queue}.", options.Queue);
        try
        {
            await disconnected.Task.WaitAsync(stoppingToken);
        }
        finally
        {
            await session.CancelAsync();
        }
    }

    private async Task<bool> ProcessAsync(BasicDeliverEventArgs delivery, CancellationToken cancellationToken)
    {
        ProjectionEvent message;
        try
        {
            message = Decode(delivery);
        }
        catch (Exception error) when (error is JsonException or InvalidProjectionEvent)
        {
            logger.LogWarning("Evento geoespacial rechazado. Causa: {Reason}.",
                error is InvalidProjectionEvent invalid ? invalid.Message : "invalid_json");
            return false;
        }

        for (var attempt = 1; attempt <= MaximumAttempts; attempt++)
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(TimeSpan.FromSeconds(5));
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                var projection = scope.ServiceProvider.GetRequiredService<IncidentProjection>();
                await projection.ProcessAsync(message, timeout.Token);
                return true;
            }
            catch (InvalidProjectionEvent error)
            {
                logger.LogWarning("Evento {EventId} rechazado. Causa: {Reason}.", message.EventId, error.Message);
                return false;
            }
            catch (Exception error) when (!cancellationToken.IsCancellationRequested)
            {
                logger.LogWarning("Evento {EventId}, intento {Attempt}/{Maximum}. Tipo: {Type}.",
                    message.EventId, attempt, MaximumAttempts, error.GetType().Name);
            }

            if (attempt < MaximumAttempts)
                await Task.Delay(TimeSpan.FromSeconds(1 << (attempt - 1)), cancellationToken);
        }

        return false;
    }

    private static ProjectionEvent Decode(BasicDeliverEventArgs delivery)
    {
        if (delivery.Body.IsEmpty || delivery.Body.Length > MaximumMessageBytes)
            throw new InvalidProjectionEvent("invalid_size");
        var body = delivery.Body.Span;
        return delivery.RoutingKey switch
        {
            IncidentRabbitTopology.Created => ProjectionEvent.From(Read<IncidentCreatedV1>(body)),
            IncidentRabbitTopology.StatusChanged => ProjectionEvent.From(Read<IncidentStatusChangedV1>(body)),
            IncidentRabbitTopology.Resolved => ProjectionEvent.From(Read<IncidentResolvedV1>(body)),
            _ => throw new InvalidProjectionEvent("unknown_routing_key")
        };
    }

    private static T Read<T>(ReadOnlySpan<byte> body) where T : class =>
        JsonSerializer.Deserialize<T>(body, WireJson) ?? throw new InvalidProjectionEvent("null_payload");
}
