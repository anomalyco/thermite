// A case of "thermite plugin test": a repository thermite names, and what is in it. Against GitHub itself, with
// --live, it is made under the account of the token in use, as a private repository whose name starts with
// thermite-test-, and deleted again.

const github = thermite.plugin("./plugins/github", {})

const repo = github.Repository("repo", {
  description: "made by thermite's tests, which delete it again",
  private: true,
  hasWiki: false,
  autoInit: true,
  topics: ["thermite-test"],
})

// What is in the repository takes its name, which isn't known until the repository exists.
const label = github.Label("label", {
  repository: repo.name,
  name: "thermite",
  color: "d73a4a",
  description: "made by thermite",
})

const notes = github.File("notes", {
  repository: repo.name,
  path: "docs/notes.md",
  content: "# Notes\n\nmade by thermite\n",
})

github.ActionsVariable("stage", { repository: repo.name, name: "THERMITE_STAGE", value: thermite.stage })

return { repository: repo.fullName, url: repo.htmlUrl, label: label.id, notes: notes.sha }
