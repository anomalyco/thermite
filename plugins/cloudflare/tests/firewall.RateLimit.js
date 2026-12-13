// A case of "thermite plugin test" for cloudflare.firewall.RateLimit.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.firewall.RateLimit("case", {
  zoneId: zone.id,
  action: { mode: "simulate", timeout: 60 },
  match: { request: { url: "dev.example.org/thermite-test-rate-limit/*", methods: ["GET"], schemes: ["HTTPS"] } },
  period: 60,
  threshold: 100,
})

return { id: made.id }
