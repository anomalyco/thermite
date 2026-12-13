// A case of "thermite plugin test" for github.actions.EnvironmentSecret: a secret of an environment's Actions
// workflows, whose value is sealed to the environment's public key on its way out. Live, it runs in a private
// repository of the token's own account that the case makes and deletes, as everything the case makes is in it. A
// secret's name is letters, digits and underscores, which GitHub keeps in capitals.

const github = thermite.plugin("./plugins/github", {})

const random = thermite.plugin("thermite:random", {})
const repo = github.Repository("parent-repository", { private: true, autoInit: true, description: "made by thermite's tests, which delete it again" })
const environment = github.repos.Environment("parent-environment", { repository: repo.name, environmentName: "thermite-test-environment", deploymentBranchPolicy: { protectedBranches: false, customBranchPolicies: true } })
const value = random.Password("value", { length: 32 }).result

const made = github.actions.EnvironmentSecret("case", { repository: repo.name, environmentName: environment.name, secretName: "THERMITE_TEST", value })

return { name: made.name }
