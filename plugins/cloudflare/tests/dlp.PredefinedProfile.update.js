// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.dlp.PredefinedProfile, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentPredefinedProfileConfig = cloudflare.dlp.PredefinedProfileConfig("parentpredefinedprofileconfig", {
  "confidenceThreshold": "low"
})

const made = cloudflare.dlp.PredefinedProfile("case", {
  "profileId": parentPredefinedProfileConfig.id,
  "aiContextEnabled": false
})

return { id: made.id }
