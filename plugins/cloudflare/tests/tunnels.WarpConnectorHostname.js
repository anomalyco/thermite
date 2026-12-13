// A case of "thermite plugin test" for cloudflare.tunnels.WarpConnectorHostname: a hostname of a WARP connector tunnel in the dev account.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parent = cloudflare.tunnels.WarpConnector("parent", { name: "thermite-test-warp-hostname-parent" })

const made = cloudflare.tunnels.WarpConnectorHostname("case", {
  tunnelId: parent.id,
  hostname: "thermite-test-warp-a",
  canonical: true
})

return { id: made.id, hostname: made.hostname }
