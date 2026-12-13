// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for github.repos.Collaborator, made up from GitHub's description by scripts/factory.

const github = thermite.plugin("./plugins/github", {})

const repo = github.Repository("parent-repository", { private: true, autoInit: true, description: "made by thermite's tests, which delete it again" })

const made = github.repos.Collaborator("case", {
  "repository": repo.name,
  "username": "thermite-test-username",
  "permission": "thermite-test-updated"
})

return {}
