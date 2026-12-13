// A case of "thermite plugin test" for cloudflare.access.McpServer.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.access.McpServer("case", {
  "name": "thermite-test-mcp",
  "authType": "unauthenticated",
  "hostname": "https://thermite-test-mcp.dev.example.org/mcp",
  "description": "thermite-test mcp server"
})

return { id: made.id }
