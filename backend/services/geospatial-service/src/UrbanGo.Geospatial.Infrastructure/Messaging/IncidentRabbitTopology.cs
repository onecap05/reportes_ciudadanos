using RabbitMQ.Client;

namespace UrbanGo.Geospatial.Infrastructure.Messaging;

public sealed record IncidentRabbitOptions(string Host, string Username, string Password,
    string Exchange, string Queue)
{
    public const string DefaultExchange = "urbango.incidents.v1";
    public const string DefaultQueue = "urbango.geospatial.incidents.v1";
}

internal sealed class IncidentRabbitTopology(IncidentRabbitOptions options)
{
    public const string Created = "incident.created.v1";
    public const string StatusChanged = "incident.status-changed.v1";
    public const string Resolved = "incident.resolved.v1";
    public static readonly string[] Routes = [Created, StatusChanged, Resolved];

    public Task<IConnection> ConnectAsync(CancellationToken cancellationToken) =>
        new ConnectionFactory
        {
            HostName = options.Host,
            UserName = options.Username,
            Password = options.Password,
            AutomaticRecoveryEnabled = false,
            ClientProvidedName = options.Queue,
            RequestedConnectionTimeout = TimeSpan.FromSeconds(5)
        }.CreateConnectionAsync(cancellationToken);

    public async Task DeclareAsync(IChannel channel, CancellationToken cancellationToken)
    {
        var deadQueue = options.Queue + ".dead";
        await channel.ExchangeDeclareAsync(options.Exchange, ExchangeType.Direct, durable: true,
            autoDelete: false, cancellationToken: cancellationToken);
        await channel.QueueDeclareAsync(deadQueue, durable: true, exclusive: false, autoDelete: false,
            arguments: new Dictionary<string, object?> { ["x-queue-type"] = "quorum" },
            cancellationToken: cancellationToken);
        await channel.QueueDeclareAsync(options.Queue, durable: true, exclusive: false, autoDelete: false,
            arguments: new Dictionary<string, object?>
            {
                ["x-queue-type"] = "quorum",
                ["x-delivery-limit"] = 5,
                ["x-dead-letter-exchange"] = "",
                ["x-dead-letter-routing-key"] = deadQueue,
                ["x-dead-letter-strategy"] = "at-least-once",
                ["x-overflow"] = "reject-publish"
            }, cancellationToken: cancellationToken);
        foreach (var route in Routes)
            await channel.QueueBindAsync(options.Queue, options.Exchange, route, cancellationToken: cancellationToken);
    }
}
