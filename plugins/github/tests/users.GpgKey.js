// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for github.users.GpgKey, made up from GitHub's description by scripts/factory.

const github = thermite.plugin("./plugins/github", {})

const made = github.users.GpgKey("case", {
  "armoredPublicKey": "thermite-test"
})

return { id: made.id }
