// A case of "thermite plugin test" for cloudflare.tunnels.Route: a private network routed into a tunnel.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const tunnel = cloudflare.tunnels.Tunnel("parent-tunnel", { configSrc: "cloudflare" })

const made = cloudflare.tunnels.Route("case", {
  tunnelId: tunnel.id,
  network: "172.16.0.0/16",
  comment: "thermite-test-route-updated",
})

return { id: made.id }
