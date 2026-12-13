// A case of "thermite plugin test" for cloudflare.firewall.UserAgentBlockingRule: a challenge for a user agent nobody
// sends, on the zone of the tests. Its update changes the description in place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.firewall.UserAgentBlockingRule("case", {
  zoneId: zone.id,
  configuration: { target: "ua", value: "thermite-test-agent/0.0 (no one sends this)" },
  mode: "managed_challenge",
  description: "thermite-test-ua-rule",
  paused: false,
})

return { id: made.id }
