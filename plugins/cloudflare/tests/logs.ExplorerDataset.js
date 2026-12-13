// A case of "thermite plugin test" for cloudflare.logs.ExplorerDataset. Kept to the fake: a Log Explorer dataset needs a plan with the add-on.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.logs.ExplorerDataset("case", {
  dataset: "http_requests",
  enabled: true,
  deletionProtection: false,
  filter: "(ClientRequestHost eq \"thermite-test.dev.example.org\")",
})

return { id: made.id }
