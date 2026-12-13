// The update of the case: one prop changes in place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.pipelines.Stream("case", {
  name: "thermite_test_stream",
  format: { type: "json" },
  http: { enabled: true, authentication: false },
  workerBinding: { enabled: true },
})

return { id: made.id, name: made.name }
