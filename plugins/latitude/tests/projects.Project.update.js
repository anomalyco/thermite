// A case of "thermite plugin test" for latitude.projects.Project: a project of the team. It costs nothing, and scripts/latitude/live.sh runs it
// against Latitude.sh itself with an API key of the team (LATITUDESH_AUTH_TOKEN).

const latitude = thermite.plugin("./plugins/latitude", {})

const made = latitude.projects.Project("case", { provisioningType: "on_demand", description: "made by thermite's tests, and changed by them", environment: "Staging" })

return { id: made.id, slug: made.slug }
