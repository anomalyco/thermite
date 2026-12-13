// A case of "thermite plugin test" for github.repos.DependabotSecurityUpdates: Dependabot's security updates of a
// repository, which need its alerts on. Live, it runs in a private repository of the token's own account that the
// case makes and deletes, as everything the case makes is in it.

const github = thermite.plugin("./plugins/github", {})

const repo = github.Repository("parent-repository", { private: true, autoInit: true, description: "made by thermite's tests, which delete it again" })

const alerts = github.repos.VulnerabilityAlerts("alerts", { repository: repo.name })

github.repos.DependabotSecurityUpdates("case", { repository: repo.name }, { dependsOn: [alerts] })

return {}
