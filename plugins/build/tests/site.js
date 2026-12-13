// A case of "thermite plugin test": a build that runs on this machine as part of a deploy. A build whose key and
// output are what its note says is not run again, so a crash after it ran doesn't run it twice.

const build = thermite.plugin("./plugins/build", {})

const site = build.Build("site", {
  command: ["sh", "-c", "mkdir -p dist && echo '<h1>made by thermite</h1>' > dist/index.html"],
  output: "dist",
  inputs: [thermite.asset("thermite.js")],
})

return { hash: site.hash }
