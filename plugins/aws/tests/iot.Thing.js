// A case: an IoT thing, a group of things and a policy, all free.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const group = aws.iot.ThingGroup("fleet", { tags: { "thermite:test": "true" } })
aws.iot.Thing("sensor", { attributes: { room: "kitchen" } })
aws.iot.Policy("publish", {
  policy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Action: "iot:Publish", Resource: "arn:aws:iot:us-east-1:123456789012:topic/thermite/kitchen" }] }),
  tags: { "thermite:test": "true" },
})

return { group: group.version }
