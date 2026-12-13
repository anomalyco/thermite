// A case of "thermite plugin test" for cloudflare.k2.Stream, with a prop changed in place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.k2.Stream("case", {
  name: "thermite_test_k2_stream",
  retentionSeconds: 7200,
  http: { enabled: false },
  workerBinding: { enabled: true },
})

return { id: made.id }
