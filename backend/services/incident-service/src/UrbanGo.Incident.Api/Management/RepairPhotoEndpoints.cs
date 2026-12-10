using System.Security.Cryptography;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using UrbanGo.Incident.Api.Reports;
using UrbanGo.Incident.Application.Management;
using UrbanGo.Incident.Application.Reports;
using UrbanGo.Incident.Domain.Incidents;
using UrbanGo.Incident.Infrastructure.Evidence;
using UrbanGo.Incident.Infrastructure.Persistence;
using static UrbanGo.Incident.Api.Management.MunicipalAuthorization;

namespace UrbanGo.Incident.Api.Management;

internal static class RepairPhotoEndpoints
{
    public static async Task<IResult> UploadAsync(Guid id, long revision, HttpContext http, IWorkflowStore workflow,
        IncidentDbContext db, [FromServices] IEvidenceObjectStore objects, [FromServices] MultipartEvidence multipart,
        TimeProvider clock, CancellationToken ct)
    {
        var actor = Actor(http);
        if (await workflow.FindOrderAsync(actor.WorkScope, id, ct) is not { } detail) return Results.NotFound();
        if (detail.Order.Revision != revision || detail.Order.Status != WorkOrderStatus.InProgress)
            return Results.Problem(statusCode: 409, title: "Actualiza la orden antes de adjuntar la foto.");
        return await multipart.ProcessAsync(http.Request, async (media, token) =>
        {
            if (media.Kind != EvidenceKind.Image) return Results.Problem(statusCode: 415, title: "Adjunta una fotografía JPEG, PNG o WebP.");
            var hash = Convert.ToHexString(await SHA256.HashDataAsync(media.Content, token));
            media.Content.Position = 0;
            var key = $"repairs/{id:N}/{revision}/{hash}";
            await using var tx = await db.Database.BeginTransactionAsync(token);
            var locked = await db.Database.SqlQuery<Guid>($"""
                SELECT "Id" AS "Value" FROM work_orders WHERE "Id"={id} AND "MunicipalityId"={actor.MunicipalityId} FOR UPDATE
                """).ToListAsync(token);
            if (locked.Count != 1) return Results.NotFound();
            var order = await workflow.LoadOrderAsync(actor.WorkScope, id, token);
            if (order is null) return Results.NotFound();
            if (order.CrewId is { } crewId)
            {
                var active = await db.Database.SqlQuery<Guid>($"""
                    SELECT "Id" AS "Value" FROM repair_crews WHERE "Id"={crewId}
                    AND "MunicipalityId"={actor.MunicipalityId} AND "IsActive" FOR SHARE
                    """).ToListAsync(token);
                if (active.Count != 1 || !await db.Set<CrewMember>().AnyAsync(member => member.CrewId == crewId && member.WorkerId == actor.Id, token))
                    return Results.NotFound();
            }
            if (order.Revision != revision || order.Status != WorkOrderStatus.InProgress)
                return Results.Problem(statusCode: 409, title: "La orden cambió. Actualiza antes de continuar.");
            if (order.ResolutionPhotoRevision == revision && order.ResolutionPhotoKey != key)
                return Results.Problem(statusCode: 409, title: "Ya hay una foto para esta revisión. Consulta la evidencia existente.");
            try { await objects.PutAsync(key, media.MimeType, media.Content, media.Size, token); }
            catch (EvidenceStorageException) { return Results.Problem(statusCode: 503, title: "No se pudo guardar la foto. La reparación sigue abierta."); }
            if (order.ResolutionPhotoRevision != revision)
            {
                order.AttachResolutionPhoto(Guid.NewGuid(), key, media.MimeType, media.Size, actor.Id, clock.GetUtcNow());
                await db.SaveChangesAsync(token);
            }
            await tx.CommitAsync(token);
            return Results.Ok(OrderSummary.From(order));
        }, ct);
    }

    public static async Task<IResult> DownloadAsync(Guid id, HttpContext http, IWorkflowStore workflow,
        [FromServices] IEvidenceObjectStore objects, CancellationToken ct)
    {
        var order = await workflow.LoadOrderAsync(Actor(http).WorkScope, id, ct);
        if (order?.ResolutionPhotoId is not { } photoId || order.ResolutionPhotoKey is not { } key ||
            order.ResolutionPhotoMime is not { } mime || order.ResolutionPhotoSize is not { } size ||
            order.ResolutionPhotoAt is not { } at) return Results.NotFound();
        return await EvidenceEndpoints.DownloadResultAsync(http, () => Task.FromResult<EvidenceDownload?>(
            new(new EvidenceMetadata(photoId, order.Id, "foto-reparacion", mime, size, at, "image"),
                (range, token) => objects.OpenAsync(key, size, range, token))));
    }
}
