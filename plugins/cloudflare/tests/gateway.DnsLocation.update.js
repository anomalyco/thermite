// The update of the case gateway.DnsLocation: EDNS client subnet on, in place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.gateway.DnsLocation(
  "case",
  { name: "thermite-test-dns-location", clientDefault: true, ecsSupport: true },
  { adopt: "2cdf49f94b180cf913e85c1027855ec5", retain: true },
)

return { id: made.id }
