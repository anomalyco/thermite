// A case of "thermite plugin test" for github.actions.RepositoryWorkflowPermissions: what a workflow's token may do
// in a repository. Live, it runs in a private repository of the token's own account that the case makes and deletes,
// as everything the case makes is in it.

const github = thermite.plugin("./plugins/github", {})

const repo = github.Repository("parent-repository", { private: true, autoInit: true, description: "made by thermite's tests, which delete it again" })

github.actions.RepositoryWorkflowPermissions("case", { repository: repo.name, defaultWorkflowPermissions: "write", canApprovePullRequestReviews: false })

return {}
