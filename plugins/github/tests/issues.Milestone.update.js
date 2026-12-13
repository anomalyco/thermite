// A case of "thermite plugin test" for github.issues.Milestone: a milestone of a repository's issues. Live, it runs
// in a private repository of the token's own account that the case makes and deletes, as everything the case makes is
// in it.

const github = thermite.plugin("./plugins/github", {})

const repo = github.Repository("parent-repository", { private: true, autoInit: true, description: "made by thermite's tests, which delete it again" })

const made = github.issues.Milestone("case", { repository: repo.name, title: "thermite-test-milestone", state: "closed", description: "closed by thermite" })

return { id: made.id, number: made.number }
