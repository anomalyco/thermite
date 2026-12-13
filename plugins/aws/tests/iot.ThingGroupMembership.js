// A case: a thing in a group of things, all free.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const group = aws.iot.ThingGroup("members", { name: "thermite-test-members", tags })
const thing = aws.iot.Thing("member", { name: "thermite-test-member" })
aws.iot.ThingGroupMembership("member", { thingGroupName: "thermite-test-members", thingName: "thermite-test-member" }, { dependsOn: [group, thing] })

return {}
