// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for github.teams.Repository, made up from GitHub's description by scripts/factory.

const github = thermite.plugin("./plugins/github", { owner: "thermite-fake-org" })

const parentTeam = github.teams.Team("parentteam", {})
const repo = github.Repository("parent-repository", { private: true, autoInit: true, description: "made by thermite's tests, which delete it again" })

const made = github.teams.Repository("case", {
  "teamSlug": parentTeam.id,
  "repository": repo.name,
  "permission": "thermite-test-updated"
})

return { id: made.id }
