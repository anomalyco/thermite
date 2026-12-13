// A case of "thermite plugin test" for github.actions.RepositoryOidcSubjectClaimTemplate: the claims of the subject
// of a workflow's OIDC token. Live, it runs in a private repository of the token's own account that the case makes
// and deletes, as everything the case makes is in it.

const github = thermite.plugin("./plugins/github", {})

const repo = github.Repository("parent-repository", { private: true, autoInit: true, description: "made by thermite's tests, which delete it again" })

github.actions.RepositoryOidcSubjectClaimTemplate("case", { repository: repo.name, useDefault: false, includeClaimKeys: ["repo", "context", "job_workflow_ref"] })

return {}
