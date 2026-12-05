using UrbanGo.Shared.Contracts.Security;
using RabbitMQ.Client;
using RabbitMQ.Client.Events;
using UrbanGo.Notification.Infrastructure.Email;
using UrbanGo.Shared.Contracts.Events;

namespace UrbanGo.Notification.Api;

public sealed class VerificationEmailWorker(
    IConfiguration configuration,
    MailRequestProtector protector,
    SmtpVerificationSender smtp,
    ILogger<VerificationEmailWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                var factory = new ConnectionFactory
                {
                    HostName = configuration["RabbitMq:Host"] ?? "localhost",
                    UserName = configuration["RabbitMq:Username"] ?? "guest",
                    Password = configuration["RabbitMq:Password"] ?? "guest",
                    AutomaticRecoveryEnabled = false
                };
                await using var connection = await factory.CreateConnectionAsync(stoppingToken);
                await using var channel = await connection.CreateChannelAsync(cancellationToken: stoppingToken);
                await channel.QueueDeclareAsync(MailRequestProtector.VerificationQueue,
                    durable: true, exclusive: false, autoDelete: false,
                    arguments: new Dictionary<string, object?> { ["x-message-ttl"] = 600000 },
                    cancellationToken: stoppingToken);
                await channel.BasicQosAsync(0, 1, false, stoppingToken);
                var consumer = new AsyncEventingBasicConsumer(channel);
                consumer.ReceivedAsync += async (_, delivery) =>
                {
                    var request = protector.Unprotect<EmailVerificationRequestedV1>(delivery.Body.Span, MailRequestProtector.VerificationQueue);
                    if (request is null)
                    {
                        logger.LogWarning("Protected mail request rejected (invalid envelope or key).");
                        await channel.BasicRejectAsync(delivery.DeliveryTag, false, stoppingToken);
                        return;
                    }
                    if (request.Token is not { Length: 6 } ||
                        !request.Token.All(c => c >= '0' && c <= '9') || request.ExpiresAt <= DateTimeOffset.UtcNow)
                    {
                        await channel.BasicAckAsync(delivery.DeliveryTag, false, stoppingToken);
                        return;
                    }
                    for (int attempt = 1; attempt <= 3; attempt++)
                    {
                        if (request.ExpiresAt <= DateTimeOffset.UtcNow) break;
                        try
                        {
                            await smtp.SendAsync(request, stoppingToken);
                        }
                        catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
                        {
                            logger.LogWarning("Email delivery attempt {Attempt} failed: {Diagnostic}", attempt, SmtpDiagnostics.Describe(ex));
                            if (attempt < 3) await Task.Delay(TimeSpan.FromSeconds(attempt * 2), stoppingToken);
                            continue;
                        }
                        await channel.BasicAckAsync(delivery.DeliveryTag, false, stoppingToken);
                        logger.LogInformation("Verification email delivered. Event {EventId}", request.EventId);
                        return;
                    }
                    // Do not retain expired or failed verification secrets indefinitely.
                    await channel.BasicRejectAsync(delivery.DeliveryTag, false, stoppingToken);
                    logger.LogWarning("Verification email discarded after retry limit or expiry.");
                };
                await channel.BasicConsumeAsync(MailRequestProtector.VerificationQueue,
                    autoAck: false, consumer: consumer, cancellationToken: stoppingToken);
                logger.LogInformation("Verification email consumer ready.");
                while (connection.IsOpen && channel.IsOpen)
                    await Task.Delay(1000, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                logger.LogWarning("RabbitMQ consumer unavailable ({ErrorType}). Reconnecting.", ex.GetType().Name);
            }
            await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);
        }
    }
}
