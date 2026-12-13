// A case of "thermite plugin test" for cloudflare.connectivity.DirectoryService: a service in the connectivity directory that reaches a private IP through a tunnel.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const tunnel = cloudflare.tunnels.Tunnel("parent-tunnel", { configSrc: "cloudflare" })

const made = cloudflare.connectivity.DirectoryService("case", {
  name: "thermite-test-directory-service",
  type: "http",
  host: { ipv4: "10.77.0.1", network: { tunnelId: tunnel.id } },
  httpPort: 8080,
})

return { id: made.id }
