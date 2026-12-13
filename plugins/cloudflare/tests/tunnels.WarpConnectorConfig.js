// A case of "thermite plugin test": the high-availability configuration of a WARP connector tunnel in the dev account.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parent = cloudflare.tunnels.WarpConnector("parent", { name: "thermite-test-warp-config-parent", ha: true })

const made = cloudflare.tunnels.WarpConnectorConfig("case", {
  tunnelId: parent.id,
  haMode: "local",
  config: { vips: [{ address: "10.255.0.5" }] }
})

return { haMode: made.haMode }
