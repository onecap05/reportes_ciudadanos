namespace UrbanGo.Community.Domain;
public static class CommunityPriority
{
    public static string Level(int score) => score >= 8 ? "high" : score >= 3 ? "medium" : "low";
}
