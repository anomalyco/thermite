// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for latitude.clusters.NodeGroup, made up from Latitude.sh's description by scripts/factory.

const latitude = thermite.plugin("./plugins/latitude", {})

const project = latitude.projects.Project("parent-project", { provisioningType: "on_demand" })

const made = latitude.clusters.NodeGroup("case", {
  "projectId": project.id,
  "kind": "gpu",
  "plan": "thermite-test",
  "serverCount": 1
})

return { id: made.id }
