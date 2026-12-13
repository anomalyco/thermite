const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const check = cloudflare.leakedCredentials.Check("case", {
  zoneId: zone.id,
  enabled: true,
})

const made = cloudflare.leakedCredentials.Rule("case", {
  zoneId: zone.id,
  username: 'lookup_json_string(http.request.body.raw, "user")',
  password: 'lookup_json_string(http.request.body.raw, "secret")',
}, { dependsOn: [check] })

return { id: made.id }
