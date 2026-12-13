// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for latitude.networks.FirewallAssignment, made up from Latitude.sh's description by scripts/factory.

const latitude = thermite.plugin("./plugins/latitude", {})

const project = latitude.projects.Project("parent-project", { provisioningType: "on_demand" })
const parentFirewall = latitude.networks.Firewall("parentfirewall", {
  "project": project.id
})

const made = latitude.networks.FirewallAssignment("case", {
  "firewallId": parentFirewall.id
})

return { id: made.id }
