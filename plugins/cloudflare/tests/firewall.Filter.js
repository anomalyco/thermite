// A case of "thermite plugin test" for cloudflare.firewall.Filter.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.firewall.Filter("case", {
  zoneId: zone.id,
  expression: '(http.request.uri.path eq "/thermite-test-filter")',
  description: "thermite-test-filter",
  paused: true,
})

return { id: made.id }
