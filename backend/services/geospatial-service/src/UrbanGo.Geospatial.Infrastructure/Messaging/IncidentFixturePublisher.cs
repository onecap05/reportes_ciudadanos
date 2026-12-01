using System.Text;
using System.Text.Json;
using RabbitMQ.Client;

namespace UrbanGo.Geospatial.Infrastructure.Messaging;

public sealed class IncidentFixturePublisher
{
    private readonly IncidentRabbitOptions options;
    private readonly IncidentRabbitTopology topology;

    internal IncidentFixturePublisher(IncidentRabbitOptions options, IncidentRabbitTopology topology)
    {
        this.options = options;
        this.topology = topology;
    }

    public async Task PublishAsync(Stream file, CancellationToken cancellationToken)
    {
        if (!options.Exchange.StartsWith("urbango.geospatial.test.", StringComparison.Ordinal) ||
            !options.Queue.StartsWith("urbango.geospatial.test.", StringComparison.Ordinal))
            throw new InvalidDataException("El publicador solo admite un exchange y una cola de prueba aislados.");

        using var document = await JsonDocument.ParseAsync(file, cancellationToken: cancellationToken);
        if (document.RootElement.ValueKind != JsonValueKind.Array)
            throw new InvalidDataException("Se esperaba un arreglo de mensajes de prueba.");

        var messages = document.RootElement.EnumerateArray().Select(Read).ToArray();
        await using var connection = await topology.ConnectAsync(cancellationToken);
        await using var channel = await connection.CreateChannelAsync(new CreateChannelOptions(true, true),
            cancellationToken);
        await topology.DeclareAsync(channel, cancellationToken);
        foreach (var (route, body) in messages)
        {
            await channel.BasicPublishAsync(options.Exchange, route, mandatory: true,
                basicProperties: new BasicProperties { Persistent = true, ContentType = "application/json" },
                body: body, cancellationToken: cancellationToken);
        }
    }

    private static (string Route, byte[] Body) Read(JsonElement message)
    {
        if (message.ValueKind != JsonValueKind.Object ||
            !message.TryGetProperty("routingKey", out var key) || key.ValueKind != JsonValueKind.String ||
            key.GetString() is not { } route || !IncidentRabbitTopology.Routes.Contains(route) ||
            !message.TryGetProperty("payload", out var payload))
            throw new InvalidDataException("Mensaje de prueba inválido.");

        return (route, Encoding.UTF8.GetBytes(payload.GetRawText()));
    }
}
