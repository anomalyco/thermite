// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for latitude.networks.VirtualNetworkAssignment, made up from Latitude.sh's description by scripts/factory.

const latitude = thermite.plugin("./plugins/latitude", {})

const made = latitude.networks.VirtualNetworkAssignment("case", {
  "serverId": "thermite-test",
  "virtualNetworkId": "thermite-test"
})

return { id: made.id }
