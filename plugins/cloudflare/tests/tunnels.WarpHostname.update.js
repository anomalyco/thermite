// A case of "thermite plugin test" for cloudflare.tunnels.WarpHostname: a hostname of a WARP device tunnel. Kept to the fake: no live tunnel of that kind can be made (see the patch).

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const tunnel = cloudflare.tunnels.Tunnel("parent-tunnel", { configSrc: "cloudflare" })

const made = cloudflare.tunnels.WarpHostname("case", {
  tunnelId: tunnel.id,
  hostname: "thermite-test-warp-host-2",
  canonical: true,
})

return { id: made.id, hostname: made.hostname }
