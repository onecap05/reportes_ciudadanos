using System.Text.Json;
using RabbitMQ.Client;
using UrbanGo.Notification.Application;
using UrbanGo.Shared.Contracts.Events;
namespace UrbanGo.Notification.Api;
public sealed class IncidentNotificationWorker(IConfiguration config,INotificationStore store,ILogger<IncidentNotificationWorker> logger):BackgroundService
{
    private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web);
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        while(!stop.IsCancellationRequested)
        {
            try
            {
                var factory=new ConnectionFactory {HostName=config["RabbitMq:Host"]??"rabbitmq",UserName=config["RabbitMq:Username"]??"guest",Password=config["RabbitMq:Password"]??"guest",AutomaticRecoveryEnabled=false};
                await using var conn=await factory.CreateConnectionAsync(stop);
                await using var channel=await conn.CreateChannelAsync(cancellationToken:stop);
                await channel.QueueDeclareAsync(IncidentNotificationRequestedV1.QueueName,true,false,false,cancellationToken:stop);
                logger.LogInformation("Incident notification queue ready.");
                while(conn.IsOpen && channel.IsOpen && !stop.IsCancellationRequested)
                {
                    var delivery=await channel.BasicGetAsync(IncidentNotificationRequestedV1.QueueName,false,stop);
                    if(delivery is null){await Task.Delay(500,stop);continue;}
                    try
                    {
                        var evt=JsonSerializer.Deserialize<IncidentNotificationRequestedV1>(delivery.Body.Span,Json)??throw new JsonException();
                        await store.ApplyAsync(evt,stop);
                        await channel.BasicAckAsync(delivery.DeliveryTag,false,stop);
                    }
                    catch(Exception ex) when(ex is JsonException or ArgumentException)
                    {
                        logger.LogWarning("Invalid incident notification rejected.");
                        await channel.BasicRejectAsync(delivery.DeliveryTag,false,stop);
                    }
                }
            }
            catch(OperationCanceledException) when(stop.IsCancellationRequested){break;}
            catch(Exception ex){logger.LogWarning("Notification worker retry ({ErrorType}).",ex.GetType().Name);}
            if(!stop.IsCancellationRequested) await Task.Delay(3000,stop);
        }
    }
}
