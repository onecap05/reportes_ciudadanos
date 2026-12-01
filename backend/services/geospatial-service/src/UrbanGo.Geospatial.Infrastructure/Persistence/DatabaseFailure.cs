using Npgsql;

namespace UrbanGo.Geospatial.Infrastructure.Persistence;

public static class DatabaseFailure
{
    // EF can wrap transient provider failures in InvalidOperationException.
    public static bool IsUnavailable(Exception error) =>
        ProviderError(error) is NpgsqlException or TimeoutException;

    public static string? SqlState(Exception error) =>
        (ProviderError(error) as PostgresException)?.SqlState;

    private static Exception ProviderError(Exception error) =>
        error is InvalidOperationException { InnerException: NpgsqlException or TimeoutException }
            ? error.InnerException!
            : error;
}
