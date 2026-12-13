const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.dex.Test("case", {
  name: "thermite-test-dex-test",
  data: {
    host: "https://thermite-test.dev.example.org",
    kind: "http",
    method: "GET"
  },
  enabled: false,
  interval: "0h30m0s",
  description: "thermite-test-description-updated"
})

return { id: made.id }
