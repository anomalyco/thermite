// A case of "thermite plugin test" for cloudflare.customHostnames.CustomHostname. Kept to the fake: custom hostnames
// are Cloudflare for SaaS, which the dev account doesn't have.
// The same program with the customer's metadata changed in place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

// the origin a custom hostname's traffic goes to: a name in the zone, as Cloudflare asks
cloudflare.dns.Record("origin", { zoneId: zone.id, name: "thermite-test-origin", type: "A", content: "192.0.2.20", ttl: 300 })

const made = cloudflare.customHostnames.CustomHostname("case", {
  zoneId: zone.id,
  hostname: "thermite-test-hostname.dev.example.org",
  customOriginServer: "thermite-test-origin.dev.example.org",
  ssl: { method: "txt", type: "dv" },
  customMetadata: { customer: "thermite-test-updated" },
})

return { id: made.id }
