// A case of "thermite plugin test": a WARP connector tunnel in the dev account.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.tunnels.WarpConnector("case", { name: "thermite-test-warp-connector-b" })

return { id: made.id, name: made.name, tunType: made.tunType }
