using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using Microsoft.IdentityModel.Tokens;
using UrbanGo.Identity.Application.Users;

namespace UrbanGo.Identity.Api;

public sealed class SessionTokenIssuer(string issuer, string audience, SecurityKey key)
{
    public object Issue(SessionGrant grant, bool includeRefreshToken = true)
    {
        var now = DateTime.UtcNow;
        var expires = now.AddMinutes(15);
        if (expires > grant.RefreshExpiresAt.UtcDateTime) expires = grant.RefreshExpiresAt.UtcDateTime;
        var claims = new[] {
            new Claim(JwtRegisteredClaimNames.Sub, grant.UserId.ToString()),
            new Claim(JwtRegisteredClaimNames.Jti, Guid.NewGuid().ToString()),
            new Claim("sid", grant.SessionId.ToString())
        };
        var jwt = new JwtSecurityToken(issuer, audience, claims, now, expires,
            new SigningCredentials(key, SecurityAlgorithms.HmacSha256));
        var accessToken = new JwtSecurityTokenHandler().WriteToken(jwt);
        if (!includeRefreshToken)
            return new { accessToken, tokenType = "Bearer", expiresIn = Math.Max(0, (int)(expires - now).TotalSeconds),
                refreshExpiresAt = grant.RefreshExpiresAt, userId = grant.UserId, sessionId = grant.SessionId };
        return new {
            accessToken,
            tokenType = "Bearer", expiresIn = Math.Max(0, (int)(expires - now).TotalSeconds),
            refreshToken = grant.RefreshToken, refreshExpiresAt = grant.RefreshExpiresAt
        };
    }
}
