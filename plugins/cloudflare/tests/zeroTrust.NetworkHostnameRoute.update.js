// A case of "thermite plugin test" for cloudflare.zeroTrust.NetworkHostnameRoute: a private hostname routed into a tunnel.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const tunnel = cloudflare.tunnels.Tunnel("parent-tunnel", { configSrc: "cloudflare" })

const made = cloudflare.zeroTrust.NetworkHostnameRoute("case", {
  tunnelId: tunnel.id,
  hostname: "thermite-test-hostname-route.dev.example.org",
  comment: "thermite-test-comment-updated",
})

return { id: made.id }
