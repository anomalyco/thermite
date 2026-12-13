// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for latitude.storage.LifecycleRule, made up from Latitude.sh's description by scripts/factory.

const latitude = thermite.plugin("./plugins/latitude", {})

const made = latitude.storage.LifecycleRule("case", {
  "bucketId": "thermite-test-bucket-id",
  "expirationDays": 1,
  "enabled": false
})

return { id: made.id }
