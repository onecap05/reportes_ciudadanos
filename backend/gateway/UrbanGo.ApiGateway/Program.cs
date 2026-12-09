var builder = WebApplication.CreateBuilder(args);
builder.Services.AddReverseProxy()
    .LoadFromConfig(builder.Configuration.GetSection("ReverseProxy"));

var app = builder.Build();
app.MapGet("/health", () => Results.Ok(new { service = "api-gateway", status = "ok" }));
app.Map("/api/geo/internal/{**path}", () => Results.NotFound());
app.Map("/api/notifications/internal/{**path}", () => Results.NotFound());
app.MapReverseProxy();
app.Run();
