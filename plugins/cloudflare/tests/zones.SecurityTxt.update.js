// A case of "thermite plugin test" for cloudflare.zones.SecurityTxt, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.zones.SecurityTxt("case", {
  zoneId: zone.id,
  contact: ["mailto:thermite-test-security@dev.example.org"],
  enabled: true,
  expires: "2027-06-30T00:00:00Z",
  preferredLanguages: "en",
})

return {}
