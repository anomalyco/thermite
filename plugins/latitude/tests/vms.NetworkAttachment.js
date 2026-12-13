// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for latitude.vms.NetworkAttachment, made up from Latitude.sh's description by scripts/factory.

const latitude = thermite.plugin("./plugins/latitude", {})

const project = latitude.projects.Project("parent-project", { provisioningType: "on_demand" })
const parentVirtualMachine = latitude.vms.VirtualMachine("parentvirtualmachine", {
  "project": project.id
})

const made = latitude.vms.NetworkAttachment("case", {
  "virtualMachineId": parentVirtualMachine.id,
  "virtualNetworkId": "thermite-test"
})

return { id: made.id }
