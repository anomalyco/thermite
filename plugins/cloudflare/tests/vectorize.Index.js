// A case of "thermite plugin test" for cloudflare.vectorize.Index: an index thermite names, so that a run doesn't
// meet the name an earlier run deleted.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.vectorize.Index("case", {
  description: "thermite test index",
  config: { dimensions: 32, metric: "cosine" },
})

return { id: made.id }
