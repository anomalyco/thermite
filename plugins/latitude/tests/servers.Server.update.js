// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for latitude.servers.Server, made up from Latitude.sh's description by scripts/factory.

const latitude = thermite.plugin("./plugins/latitude", {})

const project = latitude.projects.Project("parent-project", { provisioningType: "on_demand" })

const made = latitude.servers.Server("case", {
  "project": "${project.id}-updated",
  "plan": "c3-large-x86",
  "site": "AMS",
  "operatingSystem": "almalinux-10"
})

return { id: made.id }
