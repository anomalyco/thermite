// A case of "thermite plugin test" for github.repos.Environment: an environment of a repository, changed to be
// deployed to from protected branches alone. Live, it runs in a private repository of the token's own account that
// the case makes and deletes, as everything the case makes is in it.

const github = thermite.plugin("./plugins/github", {})

const repo = github.Repository("parent-repository", { private: true, autoInit: true, description: "made by thermite's tests, which delete it again" })

const made = github.repos.Environment("case", {
  repository: repo.name,
  environmentName: "thermite-test-environment",
  deploymentBranchPolicy: { protectedBranches: true, customBranchPolicies: false },
})

return { id: made.id, name: made.name }
