// The program of repository.js after an edit: every resource changes in place.

const github = thermite.plugin("./plugins/github", {})

const repo = github.Repository("repo", {
  description: "made by thermite's tests, changed by them, and deleted again",
  private: true,
  hasWiki: false,
  hasProjects: false,
  autoInit: true,
  topics: ["thermite-test", "infrastructure"],
})

const label = github.Label("label", {
  repository: repo.name,
  name: "thermite",
  color: "0e8a16",
  description: "made by thermite, and recolored",
})

const notes = github.File("notes", {
  repository: repo.name,
  path: "docs/notes.md",
  content: "# Notes\n\nmade by thermite, and written again\n",
  message: "notes: written again",
})

github.ActionsVariable("stage", { repository: repo.name, name: "THERMITE_STAGE", value: `${thermite.stage}-2` })

return { repository: repo.fullName, url: repo.htmlUrl, label: label.id, notes: notes.sha }
