const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.workers.ObservabilityQuery("case", {
  name: "thermite-test-query",
  description: "thermite-test-description-updated",
  parameters: {
    datasets: [],
    calculations: [{ operator: "count", alias: "events" }],
    limit: 10,
  },
})

return { id: made.id }
