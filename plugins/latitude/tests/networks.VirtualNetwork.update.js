// A case of "thermite plugin test" for latitude.networks.VirtualNetwork: a private network of a project at a site, which no server is in. Latitude.sh's private networks are free (latitude.sh/network). It costs nothing, and scripts/latitude/live.sh runs it
// against Latitude.sh itself with an API key of the team (LATITUDESH_AUTH_TOKEN).

const latitude = thermite.plugin("./plugins/latitude", {})

const project = latitude.projects.Project("parent-project", { provisioningType: "on_demand" })

const made = latitude.networks.VirtualNetwork("case", { description: "thermite-test-network, described again", site: "DAL", project: project.id })

return { id: made.id, vid: made.vid }
