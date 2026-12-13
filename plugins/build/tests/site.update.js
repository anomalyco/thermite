// The program of site.js after an edit: another command is another key, and the build runs again.

const build = thermite.plugin("./plugins/build", {})

const site = build.Build("site", {
  command: ["sh", "-c", "mkdir -p dist && echo '<h1>made by thermite, again</h1>' > dist/index.html"],
  output: "dist",
  inputs: [thermite.asset("thermite.js")],
})

return { hash: site.hash }
