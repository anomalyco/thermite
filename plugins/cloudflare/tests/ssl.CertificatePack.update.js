// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.ssl.CertificatePack, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.ssl.CertificatePack("case", {
  "zoneId": zone.id,
  "certificatePackId": "thermite-test-certificate-pack-id",
  "cloudflareBranding": false
})

return { id: made.id }
