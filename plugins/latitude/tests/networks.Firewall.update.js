// A case of "thermite plugin test" for latitude.networks.Firewall: a firewall of a project, which no machine is assigned to. Latitude.sh bills a firewall by the machine it protects (latitude.sh/pricing/networking): one that protects nothing costs nothing. It costs nothing, and scripts/latitude/live.sh runs it
// against Latitude.sh itself with an API key of the team (LATITUDESH_AUTH_TOKEN).

const latitude = thermite.plugin("./plugins/latitude", {})

const project = latitude.projects.Project("parent-project", { provisioningType: "on_demand" })

const made = latitude.networks.Firewall("case", {
  name: "thermite-test-firewall",
  project: project.id,
  rules: [{ from: "ANY", to: "ANY", protocol: "TCP", port: "8443", description: "the web" }],
})

return { id: made.id }
