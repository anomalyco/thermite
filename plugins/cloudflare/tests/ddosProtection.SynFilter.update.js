// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.ddosProtection.SynFilter, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.ddosProtection.SynFilter("case", {
  "expression": "(http.host eq \"thermite-test.dev.example.org\")-updated",
  "mode": "thermite-test"
})

return { id: made.id }
