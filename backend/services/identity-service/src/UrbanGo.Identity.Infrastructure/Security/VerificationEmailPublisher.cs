using System.Text.Json;
using RabbitMQ.Client;
using UrbanGo.Shared.Contracts.Events;

namespace UrbanGo.Identity.Infrastructure.Security;

public sealed class VerificationEmailPublisher(
    string host, string username, string password)
{
    public async Task PublishAsync(
        EmailVerificationRequestedV1 message, CancellationToken ct)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(15));
        var token = timeout.Token;
        var factory = new ConnectionFactory
        {
            HostName = host,
            UserName = username,
            Password = password,
            AutomaticRecoveryEnabled = false
        };
        await using var connection = await factory.CreateConnectionAsync(token);
        await using var channel = await connection.CreateChannelAsync(
            new CreateChannelOptions(true, true), token);
        await channel.QueueDeclareAsync(
            EmailVerificationRequestedV1.QueueName, durable: true,
            exclusive: false, autoDelete: false,
            arguments: new Dictionary<string, object?> { ["x-message-ttl"] = 1800000 },
            cancellationToken: token);
        var properties = new BasicProperties
        {
            Persistent = true,
            ContentType = "application/json",
            MessageId = message.EventId.ToString()
        };
        await channel.BasicPublishAsync(string.Empty,
            EmailVerificationRequestedV1.QueueName, true, properties,
            JsonSerializer.SerializeToUtf8Bytes(message), token);
    }
}
