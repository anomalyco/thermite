// The child zone us.anoma.ly, in AWS account B.
const aws = thermite.plugin("../plugins/fake", { account: "222222222222", region: "us-east-1" })

// A reusable delegation set keeps the name servers the same if the zone is ever rebuilt.
const delegation = aws.dns.DelegationSet("stable", { reference: "us-anoma-ly" })
const zone = aws.dns.Zone("us", { zoneName: "us.anoma.ly", delegationSetId: delegation.id })

return { nameServers: zone.nameServers, zoneId: zone.id }
