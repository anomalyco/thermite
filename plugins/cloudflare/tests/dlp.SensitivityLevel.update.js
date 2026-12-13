// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.dlp.SensitivityLevel, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentSensitivityGroup = cloudflare.dlp.SensitivityGroup("parentsensitivitygroup", {})

const made = cloudflare.dlp.SensitivityLevel("case", {
  "sensitivityGroupId": parentSensitivityGroup.id,
  "description": "thermite-test-description-updated"
})

return { id: made.id }
