using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using UrbanGo.Incident.Domain.Incidents;

namespace UrbanGo.Incident.Application.Categories;

public sealed record CategorySuggestion(string Code, string Name, int Score, string[] MatchedTerms);

public static class CategorySuggester
{
    private sealed record CategoryDefinition(string Code, string Name, (string Term, int Weight)[] Terms);

    private static readonly CategoryDefinition[] Categories =
    [
        new(IncidentCategory.PowerOutage, "Falla de suministro eléctrico",
        [ ("se fue la luz", 6), ("no hay luz", 5), ("apagon", 6),
          ("sin electricidad", 6), ("sin energia", 4), ("corte de energia", 6), ("luz", 1) ]),
        new(IncidentCategory.StreetLighting, "Alumbrado público",
        [ ("luminaria", 6), ("poste de luz", 6), ("farola", 6),
          ("alumbrado publico", 7), ("lampara de la calle", 6),
          ("poste apagado", 7), ("luz", 1) ]),
        new(IncidentCategory.Pothole, "Bache o daño vial",
        [ ("bache", 7), ("hoyo en la calle", 7), ("asfalto roto", 6),
          ("pavimento roto", 6), ("agujero en la calle", 7) ]),
        new(IncidentCategory.WaterLeak, "Fuga de agua",
        [ ("fuga de agua", 8), ("tuberia rota", 7), ("sale agua", 5),
          ("tubo roto", 5), ("fuga", 2) ]),
        new(IncidentCategory.Waste, "Acumulación de basura",
        [ ("basura", 6), ("residuos", 4), ("basurero clandestino", 8),
          ("desechos", 4) ])
    ];

    public static IReadOnlyList<CategorySuggestion> Suggest(string? description, int maxResults = 3)
    {
        if (string.IsNullOrWhiteSpace(description)) return [];
        var normalized = Normalize(description);
        if (normalized.Length == 0) return [];

        return Categories
            .Select(category =>
            {
                var hits = category.Terms
                    .Where(pair => Regex.IsMatch(normalized, @"(?<!\w)" + Regex.Escape(pair.Term) + @"(?!\w)", RegexOptions.CultureInvariant))
                    .ToArray();
                return new CategorySuggestion(category.Code, category.Name,
                    hits.Sum(hit => hit.Weight), hits.Select(hit => hit.Term).ToArray());
            })
            .Where(s => s.Score > 0)
            .OrderByDescending(s => s.Score)
            .ThenBy(s => s.Name)
            .Take(Math.Clamp(maxResults, 1, 5))
            .ToArray();
    }

    private static string Normalize(string text)
    {
        var chars = text.Normalize(NormalizationForm.FormD);
        var builder = new StringBuilder(chars.Length);
        foreach (var ch in chars)
        {
            if (CharUnicodeInfo.GetUnicodeCategory(ch) == UnicodeCategory.NonSpacingMark) continue;
            builder.Append(char.IsLetterOrDigit(ch) ? char.ToLowerInvariant(ch) : ' ');
        }
        return Regex.Replace(builder.ToString(), @"\s+", " ").Trim();
    }
}
