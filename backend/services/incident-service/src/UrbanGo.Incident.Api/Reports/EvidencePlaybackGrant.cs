using System.Security.Cryptography;
using Microsoft.AspNetCore.DataProtection;

namespace UrbanGo.Incident.Api.Reports;

internal sealed class EvidencePlaybackGrant(IDataProtectionProvider protection)
{
    internal const string Cookie = "urbango_video";
    private static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(10);

    internal static string PathFor(Guid report, Guid evidence) =>
        $"/api/incidents/reports/{report:D}/evidence/{evidence:D}/playback";

    private ITimeLimitedDataProtector For(Guid report, Guid evidence) =>
        protection.CreateProtector("UrbanGo.Incident.EvidencePlayback.v1")
            .CreateProtector(report.ToString("D")).CreateProtector(evidence.ToString("D")).ToTimeLimitedDataProtector();

    public void Issue(HttpContext context, Guid report, Guid evidence, bool development)
    {
        var origin = context.Request.Headers.Origin.ToString();
        var localHttp = development && (origin is "http://localhost:5173" or "http://127.0.0.1:5173");
        var credential = For(report, evidence).Protect(context.Request.Headers.Authorization.ToString(), Lifetime);
        context.Response.Cookies.Append(Cookie, credential, new CookieOptions
        {
            Path = PathFor(report, evidence), HttpOnly = true, Secure = !localHttp,
            SameSite = SameSiteMode.Strict, MaxAge = Lifetime, IsEssential = true
        });
    }

    public string? Read(Guid report, Guid evidence, string? cookie)
    {
        if (string.IsNullOrEmpty(cookie)) return null;
        try { return For(report, evidence).Unprotect(cookie); }
        catch (CryptographicException) { return null; }
        catch (FormatException) { return null; }
    }

    public static bool SameOrigin(HttpRequest request) =>
        !request.Headers.TryGetValue("Sec-Fetch-Site", out var site) || site.ToString() == "same-origin";
}
