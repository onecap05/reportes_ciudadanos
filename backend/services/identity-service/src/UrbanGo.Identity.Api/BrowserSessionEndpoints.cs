using Microsoft.AspNetCore.RateLimiting;
using UrbanGo.Identity.Application.Users;

namespace UrbanGo.Identity.Api;

public sealed record BrowserLogoutRequest(Guid SessionId);

public static class BrowserSessionEndpoints
{
    private const string CookieName = "urbango_refresh";
    // The gateway strips /api/identity before forwarding; the browser sees this full path.
    private const string CookiePath = "/api/identity/browser";

    public static void MapBrowserSessions(this WebApplication app)
    {
        var development = app.Environment.IsDevelopment();
        var configuredOrigin = app.Configuration["BrowserSession:Origin"];
        var origins = new HashSet<string>(StringComparer.Ordinal);
        if (development)
        {
            origins.Add("http://localhost:5173");
            origins.Add("http://127.0.0.1:5173");
        }
        if (!string.IsNullOrWhiteSpace(configuredOrigin))
        {
            if (!Uri.TryCreate(configuredOrigin, UriKind.Absolute, out var uri) ||
                uri.Scheme != Uri.UriSchemeHttps || configuredOrigin != uri.GetLeftPart(UriPartial.Authority) ||
                !string.IsNullOrEmpty(uri.UserInfo))
                throw new InvalidOperationException("BrowserSession:Origin must be an HTTPS origin without a path.");
            origins.Add(configuredOrigin);
        }
        // In production without an explicit HTTPS origin, browser endpoints fail closed.
        var browser = app.MapGroup("/browser");
        browser.AddEndpointFilter(async (context, next) =>
        {
            var http = context.HttpContext;
            http.Response.Headers.CacheControl = "no-store";
            var origin = http.Request.Headers.Origin.ToString();
            if (!origins.Contains(origin) || http.Request.Headers["X-UrbanGo-Browser"].ToString() != "1" ||
                (http.Request.Headers.TryGetValue("Sec-Fetch-Site", out var site) && site.ToString() != "same-origin"))
                return Results.StatusCode(StatusCodes.Status403Forbidden);
            return await next(context);
        });

        CookieOptions Options(HttpContext http) => new()
        {
            HttpOnly = true,
            Secure = !development || http.Request.Headers.Origin.ToString().StartsWith("https://", StringComparison.Ordinal),
            SameSite = SameSiteMode.Strict,
            Path = CookiePath,
            IsEssential = true
        };
        IResult Issue(HttpContext http, SessionTokenIssuer issuer, SessionGrant grant)
        {
            var options = Options(http);
            options.Expires = grant.RefreshExpiresAt;
            http.Response.Cookies.Append(CookieName, grant.RefreshToken, options);
            return Results.Ok(issuer.Issue(grant, includeRefreshToken: false));
        }
        string? Token(HttpContext http) => http.Request.Cookies[CookieName];
        void Delete(HttpContext http) => http.Response.Cookies.Delete(CookieName, Options(http));

        browser.MapPost("/login", async (LoginUserRequest request, HttpContext http, LoginUser login,
            ICredentialSessionService sessions, SessionTokenIssuer issuer, CancellationToken ct) =>
        {
            var user = await login.ExecuteAsync(request, ct);
            if (user is null) return Results.Json(new { message = "No fue posible iniciar sesión." }, statusCode: 401);
            // Replacing a browser login revokes the prior browser session, not other devices.
            await sessions.LogoutByTokenAsync(Token(http), null, ct);
            var grant = await sessions.StartAsync(user, ct);
            return grant is null ? Results.Unauthorized() : Issue(http, issuer, grant);
        }).RequireRateLimiting("login");

        browser.MapPost("/refresh", async (HttpContext http, ICredentialSessionService sessions,
            SessionTokenIssuer issuer, CancellationToken ct) =>
        {
            var grant = await sessions.RefreshAsync(Token(http), ct);
            if (grant is null) { Delete(http); return Results.Unauthorized(); }
            return Issue(http, issuer, grant);
        }).RequireRateLimiting("credentials");

        browser.MapPost("/logout", async (BrowserLogoutRequest request, HttpContext http,
            ICredentialSessionService sessions, CancellationToken ct) =>
        {
            if (request.SessionId == Guid.Empty) return Results.BadRequest();
            if (!await sessions.LogoutByTokenAsync(Token(http), request.SessionId, ct))
                return Results.Conflict(new { message = "La sesión cambió en otra pestaña." });
            // If the cookie was removed locally, revoke the matching authenticated bearer family too.
            if (Guid.TryParse(http.User.FindFirst("sub")?.Value, out var userId) &&
                Guid.TryParse(http.User.FindFirst("sid")?.Value, out var sessionId) && sessionId == request.SessionId)
                await sessions.LogoutAsync(userId, sessionId, ct);
            Delete(http);
            return Results.NoContent();
        }).RequireRateLimiting("credentials");
    }
}
