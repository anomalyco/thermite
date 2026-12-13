// The program of files.js after an edit: a file's content and mode change where it is, and a file that moves to
// another path is a new file.

const file = thermite.plugin("./plugins/file", {})

const config = file.File("config", { path: "config.json", content: "{ \"debug\": true }\n", mode: "0600" })
file.File("notes", { path: "notes.md", content: "# made by thermite's tests\n" })

return {
  config: config.path,
  program: file.getFile({ path: "thermite.js" }).size > 0,
  missing: file.findFile({ path: "missing.txt" }) === null,
}
