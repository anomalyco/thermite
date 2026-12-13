// A case of "thermite plugin test" for github.repos.EnvironmentDeploymentPolicy: a pattern of the branches an
// environment is deployed to from. Live, it runs in a private repository of the token's own account that the case
// makes and deletes, as everything the case makes is in it.

const github = thermite.plugin("./plugins/github", {})

const repo = github.Repository("parent-repository", { private: true, autoInit: true, description: "made by thermite's tests, which delete it again" })

const environment = github.repos.Environment("parent-environment", {
  repository: repo.name,
  environmentName: "thermite-test-environment",
  deploymentBranchPolicy: { protectedBranches: false, customBranchPolicies: true },
})

const made = github.repos.EnvironmentDeploymentPolicy("case", { repository: repo.name, environmentName: environment.name, name: "releases/*", type: "branch" })

return { id: made.id }
