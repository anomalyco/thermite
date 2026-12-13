// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for latitude.networks.PublicNetwork, made up from Latitude.sh's description by scripts/factory.

const latitude = thermite.plugin("./plugins/latitude", {})

const project = latitude.projects.Project("parent-project", { provisioningType: "on_demand" })

const made = latitude.networks.PublicNetwork("case", {
  "projectId": project.id,
  "site": "thermite-test",
  "size": 26
})

return { id: made.id }
