namespace UrbanGo.Notification.Domain;

public sealed record NotificationTemplate(string Title,string Message,bool Optional)
{
    public static NotificationTemplate For(string kind) => kind switch
    {
        "incident-created" => new("Reporte registrado", "Recibimos tu reporte ciudadano.", false),
        "work-assigned" => new("Trabajo asignado", "Tienes una nueva orden de trabajo.", false),
        "status-changed" => new("Estado actualizado", "El estado de tu reporte ha cambiado.", true),
        "incident-resolved" => new("Incidente resuelto", "El municipio registro la resolucion de tu reporte.", false),
        _ => throw new ArgumentException("Unknown notification kind")
    };
}
