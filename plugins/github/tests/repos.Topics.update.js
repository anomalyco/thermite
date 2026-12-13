// A case of "thermite plugin test" for github.repos.Topics: the topics of a repository, put back as they were when
// the stack lets them go. Live, it runs in a private repository of the token's own account that the case makes and
// deletes, as everything the case makes is in it.

const github = thermite.plugin("./plugins/github", {})

const repo = github.Repository("parent-repository", { private: true, autoInit: true, description: "made by thermite's tests, which delete it again" })

github.repos.Topics("case", { repository: repo.name, names: ["thermite-test","infrastructure"] })

return {}
