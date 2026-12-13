// A case of "thermite plugin test" for cloudflare.gateway.List.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.gateway.List("case", {
  "name": "thermite-test-gateway-list",
  "type": "DOMAIN",
  "description": "thermite-test-description-updated",
  "items": [
    { "value": "thermite-test-one.dev.example.org", "description": "one" },
    { "value": "thermite-test-two.dev.example.org" }
  ]
})

return { id: made.id }
