// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for latitude.kubernetes.NodePool, made up from Latitude.sh's description by scripts/factory.

const latitude = thermite.plugin("./plugins/latitude", {})

const made = latitude.kubernetes.NodePool("case", {
  "clusterId": "thermite-test-cluster-id",
  "count": 2
})

return { id: made.id }
