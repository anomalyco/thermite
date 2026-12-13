// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.devices.PostureIntegration, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.devices.PostureIntegration("case", {
  "config": {},
  "interval": "10m-updated",
  "type": "workspace_one"
})

return { id: made.id }
