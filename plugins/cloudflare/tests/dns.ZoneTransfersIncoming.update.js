// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.dns.ZoneTransfersIncoming, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.dns.ZoneTransfersIncoming("case", {
  "zoneId": zone.id,
  "autoRefreshSeconds": 86401,
  "peers": [
    "d23699a87d7cf6714e133b1f72c353a6"
  ]
})

return { id: made.id }
