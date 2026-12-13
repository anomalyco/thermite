// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for latitude.kubernetes.Cluster, made up from Latitude.sh's description by scripts/factory.

const latitude = thermite.plugin("./plugins/latitude", {})

const project = latitude.projects.Project("parent-project", { provisioningType: "on_demand" })

const made = latitude.kubernetes.Cluster("case", {
  "projectId": project.id,
  "site": "thermite-test",
  "kubernetesVersion": "1.36.3-updated"
})

return { id: made.id }
