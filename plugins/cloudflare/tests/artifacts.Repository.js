// A case of "thermite plugin test" for cloudflare.artifacts.Repository.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentNamespace = cloudflare.artifacts.Namespace("thermite-test-ns", {})

const made = cloudflare.artifacts.Repository("case", {
  namespace: parentNamespace.id,
  name: "thermite-test-repo",
  description: "thermite factory test",
})

return { id: made.id }
