// A case of "thermite plugin test" for github.repos.Release: a release of the repository's first commit, under a tag
// the release makes. Live, it runs in a private repository of the token's own account that the case makes and
// deletes, as everything the case makes is in it.

const github = thermite.plugin("./plugins/github", {})

const repo = github.Repository("parent-repository", { private: true, autoInit: true, description: "made by thermite's tests, which delete it again" })

const made = github.repos.Release("case", { repository: repo.name, tagName: "v0.0.1-thermite-test", name: "thermite-test-release, changed", prerelease: false })

return { id: made.id }
