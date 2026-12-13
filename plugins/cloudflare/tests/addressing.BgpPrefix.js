// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.addressing.BgpPrefix, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentPrefix = cloudflare.addressing.Prefix("parentprefix", {
  "asn": 13335,
  "cidr": "192.0.2.0/24"
})

const made = cloudflare.addressing.BgpPrefix("case", {
  "prefixId": parentPrefix.id,
  "cidr": "192.0.2.0/24"
})

return { id: made.id }
