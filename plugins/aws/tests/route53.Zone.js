// A case: a public hosted zone, and a record in it.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const zone = aws.route53.Zone("site", { name: "thermite-test-zone.com", comment: "made by the thermite tests", tags: { "thermite:test": "true" } })
aws.route53.Record("www", { zoneId: zone.zoneId, name: "www.thermite-test-zone.com", type: "A", ttl: 300, records: ["192.0.2.1"] })

aws.route53.DelegationSet("set", {})
aws.route53.CidrCollection("cidrs", {})

return { zone: zone.zoneId, servers: zone.nameServers }
