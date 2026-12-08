using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using UrbanGo.Incident.Application.Management;

namespace UrbanGo.Incident.Api.Management;

internal sealed class RoutePreviewGrant(IDataProtectionProvider protection)
{
    private readonly ITimeLimitedDataProtector protector = protection.CreateProtector("UrbanGo.RoutePreview.v1").ToTimeLimitedDataProtector();
    private static readonly JsonSerializerOptions Wire = new(JsonSerializerDefaults.Web);

    public static string Digest(RoutePreview route) =>
        Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(route with { SaveToken = null }, Wire)));

    public RoutePreview Sign(RoutePreview route, Guid actor) =>
        route with { SaveToken = protector.Protect($"{actor:D}/{Digest(route)}", TimeSpan.FromMinutes(30)) };

    public bool Allows(string? token, Guid actor, string digest)
    {
        if (string.IsNullOrWhiteSpace(token) || token.Length > 1024) return false;
        try { return protector.Unprotect(token) == $"{actor:D}/{digest}"; }
        catch (CryptographicException) { return false; }
    }
}
