// The program of tunnel.js after an edit: the tunnel gets a name of the program's, which renames it where it is,
// and its configuration a second rule, settings for the way to the origin, and another answer for what no rule
// takes.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const tunnel = cloudflare.tunnels.Tunnel("tunnel", { name: "thermite-test-tunnel-renamed", configSrc: "cloudflare" })

cloudflare.tunnels.Config("config", {
  tunnelId: tunnel.id,
  ingress: [
    { hostname: "thermite-test-tunnel.dev.example.org", path: "/api/*", service: "http://localhost:9090", originRequest: { connectTimeout: 10, httpHostHeader: "api.internal" } },
    { hostname: "thermite-test-tunnel.dev.example.org", service: "http://localhost:8080" },
  ],
  catchAll: "http_status:503",
  originRequest: { noTLSVerify: true },
})

cloudflare.dns.Record("tunnel", { zoneId: zone.id, name: "thermite-test-tunnel", type: "CNAME", content: tunnel.cname, proxied: true })

return { tunnel: tunnel.id, cname: tunnel.cname, token: tunnel.token, found: cloudflare.tunnels.findTunnel({ name: "thermite-test-no-such-tunnel" }) === null }