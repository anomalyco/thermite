// A case of "thermite plugin test" for github.repos.DeployKey: a deploy key, read only. The public key is one nobody
// holds the private half of: it was thrown away when the pair was made. Live, it runs in a private repository of the
// token's own account that the case makes and deletes, as everything the case makes is in it.

const github = thermite.plugin("./plugins/github", {})

const repo = github.Repository("parent-repository", { private: true, autoInit: true, description: "made by thermite's tests, which delete it again" })

const made = github.repos.DeployKey("case", {
  repository: repo.name,
  title: "thermite-test-deploy-key",
  key: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGFlnUHP3YKpoKcz1TueGEI65L0Xpwaf5yTP52vNB3il",
  readOnly: true,
})

return { id: made.id }
