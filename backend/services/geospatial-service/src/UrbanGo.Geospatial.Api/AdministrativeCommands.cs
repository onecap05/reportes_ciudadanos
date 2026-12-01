using Microsoft.EntityFrameworkCore;
using UrbanGo.Geospatial.Application.Municipalities;
using UrbanGo.Geospatial.Domain.Entities;
using UrbanGo.Geospatial.Infrastructure.Import;
using UrbanGo.Geospatial.Infrastructure.Messaging;
using UrbanGo.Geospatial.Infrastructure.Persistence;

namespace UrbanGo.Geospatial.Api;

internal static class AdministrativeCommands
{
    public static async Task<int> RunAsync(IServiceProvider services, string[] args)
    {
        using var cancellation = new CancellationTokenSource();
        ConsoleCancelEventHandler cancel = (_, e) =>
        {
            e.Cancel = true;
            cancellation.Cancel();
        };
        Console.CancelKeyPress += cancel;

        try
        {
            await using var scope = services.CreateAsyncScope();
            var provider = scope.ServiceProvider;
            var administration = provider.GetRequiredService<MunicipalityAdministration>();
            switch (args)
            {
                case ["publish-test-events", var file]:
                    await using (var stream = File.OpenRead(file))
                        await provider.GetRequiredService<IncidentFixturePublisher>()
                            .PublishAsync(stream, cancellation.Token);
                    Console.WriteLine("Eventos de prueba confirmados por RabbitMQ.");
                    return 0;

                case ["migrate"]:
                    var db = provider.GetRequiredService<GeospatialDbContext>();
                    await db.Database.MigrateAsync(cancellation.Token);
                    Console.WriteLine("Migraciones de geospatial_db aplicadas.");
                    return 0;

                case ["import", .. var files] when files.Length > 0:
                    var reader = provider.GetRequiredService<InegiGeoJsonReader>();
                    var items = new List<Municipality>();
                    foreach (var path in files)
                    {
                        try
                        {
                            await using var stream = File.OpenRead(path);
                            items.AddRange(await reader.ReadAsync(stream, cancellation.Token));
                        }
                        catch (InvalidDataException error)
                        {
                            throw new InvalidDataException($"{Path.GetFileName(path)}: {error.Message}", error);
                        }
                    }

                    var result = await administration.ImportAsync(items, cancellation.Token);
                    Console.WriteLine($"Insertados: {result.Inserted}. Actualizados: {result.Updated}. Sin cambios: {result.Unchanged}.");
                    return 0;

                case ["set-active", var code, var value] when bool.TryParse(value, out var active):
                    if (!await administration.SetActiveAsync(code, active, cancellation.Token))
                    {
                        Console.Error.WriteLine("No se encontró ese municipio.");
                        return 1;
                    }
                    Console.WriteLine($"Municipio {code}. Activo: {active}.");
                    return 0;

                default:
                    Console.Error.WriteLine("Uso: migrate | import archivo.geojson [...] | set-active CVEGEO true|false | publish-test-events archivo.json");
                    return 2;
            }
        }
        catch (OperationCanceledException) when (cancellation.IsCancellationRequested)
        {
            Console.Error.WriteLine("Operación cancelada.");
            return 130;
        }
        catch (Exception error) when (error is InvalidDataException or ArgumentException)
        {
            Console.Error.WriteLine(error.Message);
            return 1;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine($"Falló la operación ({error.GetType().Name}). SQLSTATE: {DatabaseFailure.SqlState(error)}.");
            return 1;
        }
        finally
        {
            Console.CancelKeyPress -= cancel;
        }
    }
}
