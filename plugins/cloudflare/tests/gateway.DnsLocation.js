// A case of "thermite plugin test" for cloudflare.gateway.DnsLocation. Cloudflare makes an account's first Gateway
// location its default and won't delete the default, so the dev account keeps one, thermite-test-dns-location, as a
// fixture: the case takes it over by its ID and leaves it when the stack lets it go (retain). Its update turns EDNS
// client subnet on in place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.gateway.DnsLocation(
  "case",
  { name: "thermite-test-dns-location", clientDefault: true, ecsSupport: false },
  { adopt: "2cdf49f94b180cf913e85c1027855ec5", retain: true },
)

return { id: made.id }
