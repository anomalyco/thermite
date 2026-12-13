// A case of "thermite plugin test" for cloudflare.firewall.Rule.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.firewall.Rule("case", {
  zoneId: zone.id,
  action: { mode: "simulate" },
  filter: { expression: '(http.request.uri.path eq "/thermite-test-firewall-rule")', description: "thermite-test-firewall-rule" },
})

return { id: made.id }
