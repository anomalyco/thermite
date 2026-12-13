// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.stream.AudioTrack, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.stream.AudioTrack("case", {
  "accountOrZone": "thermite-test-account-or-zone",
  "accountOrZoneId": "thermite-test-account-or-zone-id",
  "identifier": "thermite-test-identifier",
  "state": "customized",
  "url": "https://example.com"
})

return { id: made.id }
