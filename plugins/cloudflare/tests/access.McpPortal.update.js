// A case of "thermite plugin test" for cloudflare.access.McpPortal.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.access.McpPortal("case", {
  name: "thermite-test-portal",
  hostname: "thermite-test-portal.dev.example.org",
  description: "thermite-test portal updated",
  servers: [],
})

return { id: made.id }
