// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for latitude.servers.DeployConfig, made up from Latitude.sh's description by scripts/factory.

const latitude = thermite.plugin("./plugins/latitude", {})

const project = latitude.projects.Project("parent-project", { provisioningType: "on_demand" })
const parentServer = latitude.servers.Server("parentserver", {
  "project": project.id,
  "plan": "c3-large-x86",
  "site": "AMS",
  "operatingSystem": "almalinux-10"
})

const made = latitude.servers.DeployConfig("case", {
  "serverId": parentServer.id,
  "hostname": "thermite-test-hostname-updated"
})

return { id: made.id }
