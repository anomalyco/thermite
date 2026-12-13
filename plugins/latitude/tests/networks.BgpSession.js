// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for latitude.networks.BgpSession, made up from Latitude.sh's description by scripts/factory.

const latitude = thermite.plugin("./plugins/latitude", {})

const project = latitude.projects.Project("parent-project", { provisioningType: "on_demand" })
const parentElasticIp = latitude.networks.ElasticIp("parentelasticip", {
  "projectId": project.id
})

const made = latitude.networks.BgpSession("case", {
  "elasticIpId": parentElasticIp.id,
  "serverId": "thermite-test"
})

return { id: made.id }
