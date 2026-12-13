// A case of "thermite plugin test": a tunnel that is configured from Cloudflare, the rule that sends a hostname
// into it, and the record that points the hostname at it. Nothing runs the tunnel: a cloudflared with its token
// would.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

// thermite names the tunnel: thermite-test-<stage>-tunnel-<suffix>.
const tunnel = cloudflare.tunnels.Tunnel("tunnel", { configSrc: "cloudflare" })

cloudflare.tunnels.Config("config", {
  tunnelId: tunnel.id,
  ingress: [{ hostname: "thermite-test-tunnel.dev.example.org", service: "http://localhost:8080" }],
})

// A hostname goes into a tunnel through a proxied CNAME to the tunnel's own address.
cloudflare.dns.Record("tunnel", { zoneId: zone.id, name: "thermite-test-tunnel", type: "CNAME", content: tunnel.cname, proxied: true })

// The token is a secret: the stack's output is a handle, and state holds its ciphertext.
return { tunnel: tunnel.id, cname: tunnel.cname, token: tunnel.token, found: cloudflare.tunnels.findTunnel({ name: "thermite-test-no-such-tunnel" }) === null }