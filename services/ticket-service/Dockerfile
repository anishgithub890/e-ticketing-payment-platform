FROM mcr.microsoft.com/dotnet/sdk:10.0.405 AS build
WORKDIR /app
COPY Directory.Build.props ./
COPY src/TicketService/TicketService.csproj src/TicketService/packages.lock.json src/TicketService/
RUN --mount=type=cache,target=/root/.nuget/packages \
    dotnet restore src/TicketService --locked-mode
COPY src/ src/
RUN --mount=type=cache,target=/root/.nuget/packages \
    dotnet publish src/TicketService --no-restore -c Release -o /out

FROM mcr.microsoft.com/dotnet/aspnet:10.0.16
WORKDIR /app
COPY --from=build /out .
USER $APP_UID
EXPOSE 8080
ENTRYPOINT ["dotnet", "TicketService.dll"]
