// A case of "thermite plugin test" for cloudflare.customHostnames.FallbackOrigin, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.customHostnames.FallbackOrigin("case", {
  "zoneId": zone.id,
  "origin": "thermite-test-fallback.dev.example.org-updated"
})

return {}
