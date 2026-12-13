// A case of "thermite plugin test" for github.dependabot.Secret: a secret Dependabot's updates of a repository get,
// whose value is sealed to the repository's Dependabot key on its way out. Live, it runs in a private repository of
// the token's own account that the case makes and deletes, as everything the case makes is in it. A secret's name is
// letters, digits and underscores, which GitHub keeps in capitals.

const github = thermite.plugin("./plugins/github", {})

const random = thermite.plugin("thermite:random", {})
const repo = github.Repository("parent-repository", { private: true, autoInit: true, description: "made by thermite's tests, which delete it again" })
const value = random.Password("value", { length: 32 }).result

const made = github.dependabot.Secret("case", { repository: repo.name, secretName: "THERMITE_TEST", value })

return { name: made.name }
