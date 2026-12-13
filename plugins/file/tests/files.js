// A case of "thermite plugin test": files in the project's directory, and what reads of files find. There is no
// API: a file is on this machine.

const file = thermite.plugin("./plugins/file", {})

const config = file.File("config", { path: "config.json", content: "{ \"debug\": false }\n", mode: "0644" })
file.File("notes", { path: "notes.txt", content: "made by thermite's tests\n" })

return {
  config: config.path,
  program: file.getFile({ path: "thermite.js" }).size > 0,
  missing: file.findFile({ path: "missing.txt" }) === null,
}
