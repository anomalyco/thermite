// The same program with one prop changed in place: the filter.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.logs.ExplorerDataset("case", {
  dataset: "http_requests",
  enabled: true,
  deletionProtection: false,
  filter: "(ClientRequestHost eq \"thermite-test-updated.dev.example.org\")",
})

return { id: made.id }
