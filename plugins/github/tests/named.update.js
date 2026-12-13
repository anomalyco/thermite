// The program of named.js with another name for the repository. The repository is renamed where it is, and its
// label and its file stay where they are: each is in the repository by the repository's ID, which a rename keeps.
// Their update writes the new name into their rows and asks GitHub for nothing.

const github = thermite.plugin("./plugins/github", {})

const user = github.getUser()

const repo = github.Repository("named", { name: "thermite-test-renamed", private: true, description: `a repository of ${user.login}` })

github.Label("label", { repository: repo.name, name: "thermite", color: "d73a4a" })

github.File("readme", { repository: repo.name, path: "README.md", content: "# thermite-test\n" })

return { repository: repo.fullName, owner: user.login, there: github.findRepository({ name: "thermite-test-nowhere" }) === null }
