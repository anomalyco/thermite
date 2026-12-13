// A case of "thermite plugin test" for github.repos.Webhook: a webhook to a URL that takes nothing, and isn't active.
// Live, it runs in a private repository of the token's own account that the case makes and deletes, as everything the
// case makes is in it.

const github = thermite.plugin("./plugins/github", {})

const repo = github.Repository("parent-repository", { private: true, autoInit: true, description: "made by thermite's tests, which delete it again" })

const made = github.repos.Webhook("case", {
  repository: repo.name,
  config: { url: "https://example.com/thermite-test", contentType: "json" },
  events: ["push","release"],
  active: false,
})

return { id: made.id }
