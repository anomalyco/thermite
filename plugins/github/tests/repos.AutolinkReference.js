// A case of "thermite plugin test" for github.repos.AutolinkReference: a prefix that links what follows it to another
// site. Live, it runs in a private repository of the token's own account that the case makes and deletes, as
// everything the case makes is in it.

const github = thermite.plugin("./plugins/github", {})

const repo = github.Repository("parent-repository", { private: true, autoInit: true, description: "made by thermite's tests, which delete it again" })

const made = github.repos.AutolinkReference("case", { repository: repo.name, keyPrefix: "THERMITE-", urlTemplate: "https://example.com/thermite-test/<num>", isAlphanumeric: false })

return { id: made.id }
