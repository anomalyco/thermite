// A case of "thermite plugin test" for cloudflare.firewall.ZoneLockdown.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.firewall.ZoneLockdown("case", {
  zoneId: zone.id,
  configurations: [{ target: "ip", value: "198.51.100.77" }],
  urls: ["dev.example.org/thermite-test-lockdown/*", "dev.example.org/thermite-test-lockdown-two/*"]
})

return { id: made.id }
