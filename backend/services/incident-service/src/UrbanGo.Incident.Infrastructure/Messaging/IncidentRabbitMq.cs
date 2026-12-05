using System.Text;
using RabbitMQ.Client;
using UrbanGo.Shared.Contracts.Events;

namespace UrbanGo.Incident.Infrastructure.Messaging;

internal sealed record IncidentRabbitOptions(string Host, int Port, string Username, string Password,
    string IncidentExchange, string GeospatialQueue)
{
    public Task<IConnection> ConnectAsync(string name, CancellationToken ct) => new ConnectionFactory
    {
        HostName = Host, Port = Port, UserName = Username, Password = Password, ClientProvidedName = name,
        AutomaticRecoveryEnabled = false, RequestedConnectionTimeout = TimeSpan.FromSeconds(4),
        ContinuationTimeout = TimeSpan.FromSeconds(6)
    }.CreateConnectionAsync(ct);
}

internal sealed class RabbitOutboxPublisher(IncidentRabbitOptions options) : IOutboxPublisher, IAsyncDisposable
{
    private IConnection? connection;
    private IChannel? channel;
    private bool geospatialReady;

    public async Task PublishAsync(OutboxEvent message, CancellationToken ct)
    {
        var (exchange, key) = Route(message.Type);
        try
        {
            var publisher = await GetChannelAsync(ct);
            if (exchange.Length != 0 && !geospatialReady)
            {
                await publisher.QueueDeclarePassiveAsync(options.GeospatialQueue, ct);
                geospatialReady = true;
            }
            var properties = new BasicProperties
            {
                ContentType = "application/json", Persistent = true, MessageId = message.EventId.ToString("D"),
                Type = message.Type
            };
            // Tracked confirms throw on a nack or return for an unroutable mandatory publication.
            await publisher.BasicPublishAsync(exchange, key, mandatory: true, properties, Encoding.UTF8.GetBytes(message.Payload), ct);
        }
        catch
        {
            await DisposeAsync();
            throw;
        }
    }

    private async Task<IChannel> GetChannelAsync(CancellationToken ct)
    {
        if (channel is { IsOpen: true }) return channel;
        await DisposeAsync();
        connection = await options.ConnectAsync("urbango.incident.outbox", ct);
        channel = await connection.CreateChannelAsync(new CreateChannelOptions(true, true), ct);
        await channel.ExchangeDeclareAsync(options.IncidentExchange, ExchangeType.Direct, durable: true,
            autoDelete: false, cancellationToken: ct);
        await channel.QueueDeclareAsync(IncidentCommunitySnapshotV1.QueueName, true, false, false, cancellationToken: ct);
        await channel.QueueDeclareAsync(IncidentNotificationRequestedV1.QueueName, true, false, false, cancellationToken: ct);
        return channel;
    }

    private (string Exchange, string Key) Route(string type) => type switch
    {
        nameof(IncidentCreatedV1) => (options.IncidentExchange, "incident.created.v1"),
        nameof(IncidentStatusChangedV1) => (options.IncidentExchange, "incident.status-changed.v1"),
        nameof(IncidentResolvedV1) => (options.IncidentExchange, "incident.resolved.v1"),
        nameof(IncidentCommunitySnapshotV1) => ("", IncidentCommunitySnapshotV1.QueueName),
        nameof(IncidentNotificationRequestedV1) => ("", IncidentNotificationRequestedV1.QueueName),
        _ => throw new InvalidOperationException("Tipo de evento de Incident desconocido.")
    };

    public async ValueTask DisposeAsync()
    {
        var oldChannel = channel;
        var oldConnection = connection;
        channel = null;
        connection = null;
        geospatialReady = false;
        try
        {
            if (oldChannel is not null) await oldChannel.DisposeAsync();
        }
        finally
        {
            if (oldConnection is not null) await oldConnection.DisposeAsync();
        }
    }
}
