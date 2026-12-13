// A build as part of a deploy: one "thermite apply" builds the site and deploys what was built.
//
//   thermite apply --stage dev      builds web/ into web/dist, then writes out/dev/release.json from the build's hash
//   thermite apply --stage dev      again: nothing changed, so nothing is built
//   edit web/src/index.html         the build's key changes: the plan shows the build, and the release follows it

const build = thermite.plugin("thermite:build", {})
const file = thermite.plugin("thermite:file", {})

const site = build.Build("site", {
  cwd: "web",
  command: ["sh", "build.sh"],
  // What the build reads. A change of any of it is another key, and a build.
  inputs: [thermite.asset("web/src"), thermite.asset("web/build.sh")],
  env: { SITE_TITLE: `hello from ${thermite.stage}` },
  output: "dist",
})

// What is deployed takes the hash of the build's output: it comes after the build, and changes when the output does.
file.File("release", {
  path: `out/${thermite.stage}/release.json`,
  content: JSON.stringify({ site: site.path, hash: site.hash }) + "\n",
})

return { site: site.path, key: site.key, hash: site.hash }
