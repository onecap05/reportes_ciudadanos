FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY . .
RUN dotnet restore services/community-service/src/UrbanGo.Community.Api/UrbanGo.Community.Api.csproj
RUN dotnet publish services/community-service/src/UrbanGo.Community.Api/UrbanGo.Community.Api.csproj -c Release --no-restore -o /app/publish

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
ENV ASPNETCORE_HTTP_PORTS=8080
COPY --from=build /app/publish .
EXPOSE 8080
USER $APP_UID
ENTRYPOINT ["dotnet", "UrbanGo.Community.Api.dll"]
