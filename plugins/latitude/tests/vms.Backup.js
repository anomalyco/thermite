// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for latitude.vms.Backup, made up from Latitude.sh's description by scripts/factory.

const latitude = thermite.plugin("./plugins/latitude", {})

const made = latitude.vms.Backup("case", {
  "virtualMachine": "thermite-test"
})

return { id: made.id }
