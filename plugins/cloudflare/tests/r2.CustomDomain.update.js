// A case of "thermite plugin test" for cloudflare.r2.CustomDomain: a bucket served at a hostname of dev.example.org.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const bucket = cloudflare.r2.Bucket("parent-bucket", { name: "thermite-test-custom-domain-bucket" })

const made = cloudflare.r2.CustomDomain("case", {
  bucketName: bucket.name,
  domain: "thermite-test-r2.dev.example.org",
  zoneId: zone.id,
  enabled: false,
  minTLS: "1.3",
})

return { id: made.id }
