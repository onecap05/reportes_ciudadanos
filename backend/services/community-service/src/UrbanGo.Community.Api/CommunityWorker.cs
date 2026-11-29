using System.Text;
using System.Text.Json;
using RabbitMQ.Client;
using UrbanGo.Community.Application;
using UrbanGo.Shared.Contracts.Events;
namespace UrbanGo.Community.Api;
public sealed class CommunityWorker(IConfiguration config,ICommunityStore store,ILogger<CommunityWorker> logger) : BackgroundService
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        while (!stop.IsCancellationRequested)
        {
            try
            {
                var factory = new ConnectionFactory { HostName=config["RabbitMq:Host"] ?? "rabbitmq", UserName=config["RabbitMq:Username"] ?? "guest", Password=config["RabbitMq:Password"] ?? "guest", AutomaticRecoveryEnabled=false };
                await using var conn = await factory.CreateConnectionAsync(stop);
                await using var incoming = await conn.CreateChannelAsync(cancellationToken:stop);
                await using var outgoing = await conn.CreateChannelAsync(new CreateChannelOptions(true,true),stop);
                await incoming.QueueDeclareAsync(IncidentCommunitySnapshotV1.QueueName,true,false,false,cancellationToken:stop);
                await outgoing.QueueDeclareAsync(IncidentCommunityPriorityChangedV1.QueueName,true,false,false,cancellationToken:stop);
                logger.LogInformation("Community RabbitMQ queues ready.");
                while (conn.IsOpen && incoming.IsOpen && outgoing.IsOpen && !stop.IsCancellationRequested)
                {
                    var delivery=await incoming.BasicGetAsync(IncidentCommunitySnapshotV1.QueueName,false,stop);
                    if(delivery is not null)
                    {
                        try
                        {
                            var message=JsonSerializer.Deserialize<IncidentCommunitySnapshotV1>(delivery.Body.Span,Json) ?? throw new JsonException();
                            await store.ApplySnapshotAsync(message,stop);
                            await incoming.BasicAckAsync(delivery.DeliveryTag,false,stop);
                        }
                        catch(Exception ex) when (ex is JsonException or ArgumentException)
                        {
                            logger.LogWarning("Invalid incident snapshot rejected.");
                            await incoming.BasicRejectAsync(delivery.DeliveryTag,false,stop);
                        }
                        // Temporary exceptions close the channel and return the unacked message to the queue.
                    }
                    var pending=await store.NextPendingAsync(stop);
                    if(pending is not null)
                    {
                        using var timeout=CancellationTokenSource.CreateLinkedTokenSource(stop);
                        timeout.CancelAfter(TimeSpan.FromSeconds(15));
                        var props=new BasicProperties { Persistent=true,ContentType="application/json",MessageId=pending.EventId.ToString() };
                        await outgoing.BasicPublishAsync(string.Empty,IncidentCommunityPriorityChangedV1.QueueName,true,props,Encoding.UTF8.GetBytes(pending.Payload),timeout.Token);
                        await store.MarkPublishedAsync(pending.EventId,stop);
                    }
                    if(delivery is null && pending is null) await Task.Delay(500,stop);
                }
            }
            catch(OperationCanceledException) when(stop.IsCancellationRequested) { break; }
            catch(Exception ex) { logger.LogWarning("Community worker retry ({ErrorType}).",ex.GetType().Name); }
            if(!stop.IsCancellationRequested) await Task.Delay(3000,stop);
        }
    }
}
