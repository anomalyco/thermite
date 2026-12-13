// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for latitude.baselines.Baseline, made up from Latitude.sh's description by scripts/factory.

const latitude = thermite.plugin("./plugins/latitude", {})

const made = latitude.baselines.Baseline("case", {
  "targetType": "all_servers",
  "operatingSystem": "thermite-test"
})

return { id: made.id }
