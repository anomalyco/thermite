// A case of "thermite plugin test": a repository under a name the program gives, with a label and a file in it,
// and what a read finds. Its update renames the repository.

const github = thermite.plugin("./plugins/github", {})

const user = github.getUser()

const repo = github.Repository("named", { name: "thermite-test-named", private: true, description: `a repository of ${user.login}` })

// What is in a repository takes the repository's name, and so is made after it.
github.Label("label", { repository: repo.name, name: "thermite", color: "d73a4a" })

github.File("readme", { repository: repo.name, path: "README.md", content: "# thermite-test\n" })

return { repository: repo.fullName, owner: user.login, there: github.findRepository({ name: "thermite-test-nowhere" }) === null }
