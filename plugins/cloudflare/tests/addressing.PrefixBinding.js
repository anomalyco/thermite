// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.addressing.PrefixBinding, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentPrefix = cloudflare.addressing.Prefix("parentprefix", {
  "asn": 13335,
  "cidr": "192.0.2.0/24"
})

const made = cloudflare.addressing.PrefixBinding("case", {
  "prefixId": parentPrefix.id,
  "cidr": "192.0.2.0/24",
  "serviceId": "eb0c0855275955aaa5ec918832227161"
})

return { id: made.id }
