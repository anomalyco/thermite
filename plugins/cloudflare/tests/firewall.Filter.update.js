// The same program with one prop changed in place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.firewall.Filter("case", {
  zoneId: zone.id,
  expression: '(http.request.uri.path eq "/thermite-test-filter")',
  description: "thermite-test-filter-changed",
  paused: true,
})

return { id: made.id }
