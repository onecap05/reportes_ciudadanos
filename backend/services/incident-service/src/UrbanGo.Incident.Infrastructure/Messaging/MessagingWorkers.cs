using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using RabbitMQ.Client;
using UrbanGo.Shared.Contracts.Events;

namespace UrbanGo.Incident.Infrastructure.Messaging;

internal sealed class OutboxWorker(IServiceScopeFactory scopes, ILogger<OutboxWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                if (!await scope.ServiceProvider.GetRequiredService<OutboxDispatch>().RunOnceAsync(stoppingToken))
                    await Task.Delay(400, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception error)
            {
                logger.LogWarning("Incident outbox dispatch will retry ({Reason}).", error.GetType().Name);
                await Task.Delay(TimeSpan.FromSeconds(3), stoppingToken);
            }
        }
    }
}

internal sealed class CommunityPriorityWorker(IncidentRabbitOptions options, IServiceScopeFactory scopes,
    ILogger<CommunityPriorityWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var queue = IncidentCommunityPriorityChangedV1.QueueName;
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await using var connection = await options.ConnectAsync("urbango.incident.community-priority", stoppingToken);
                await using var channel = await connection.CreateChannelAsync(cancellationToken: stoppingToken);
                await channel.QueueDeclareAsync(queue, true, false, false, cancellationToken: stoppingToken);
                while (channel.IsOpen && !stoppingToken.IsCancellationRequested)
                {
                    var delivery = await channel.BasicGetAsync(queue, autoAck: false, stoppingToken);
                    if (delivery is null)
                    {
                        await Task.Delay(500, stoppingToken);
                        continue;
                    }

                    await using var scope = scopes.CreateAsyncScope();
                    var inbox = scope.ServiceProvider.GetRequiredService<CommunityPriorityInbox>();
                    var result = await inbox.ReceiveAsync(delivery.Body, stoppingToken);
                    if (result == PriorityReceipt.Invalid)
                    {
                        logger.LogWarning("Incident rejected an invalid Community priority event.");
                        await channel.BasicRejectAsync(delivery.DeliveryTag, requeue: false, stoppingToken);
                    }
                    else
                    {
                        await channel.BasicAckAsync(delivery.DeliveryTag, multiple: false, stoppingToken);
                    }
                }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception error)
            {
                // Closing an unacked delivery leaves it available for redelivery.
                logger.LogWarning("Incident Community priority consumer will reconnect ({Reason}).", error.GetType().Name);
            }

            if (!stoppingToken.IsCancellationRequested) await Task.Delay(TimeSpan.FromSeconds(3), stoppingToken);
        }
    }
}
