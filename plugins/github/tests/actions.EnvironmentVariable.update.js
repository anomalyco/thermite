// A case of "thermite plugin test" for github.actions.EnvironmentVariable: a variable of an environment's Actions
// workflows. Live, it runs in a private repository of the token's own account that the case makes and deletes, as
// everything the case makes is in it.

const github = thermite.plugin("./plugins/github", {})

const repo = github.Repository("parent-repository", { private: true, autoInit: true, description: "made by thermite's tests, which delete it again" })

const environment = github.repos.Environment("parent-environment", { repository: repo.name, environmentName: "thermite-test-environment" })

const made = github.actions.EnvironmentVariable("case", { repository: repo.name, environmentName: environment.name, name: "THERMITE_TEST", value: "changed by thermite" })

return { id: made.id }
