// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for github.codespaces.UserSecret, made up from GitHub's description by scripts/factory.

const github = thermite.plugin("./plugins/github", {})

const random = thermite.plugin("thermite:random", {})
const valueSecret = random.Password("value", { length: 32 }).result

const made = github.codespaces.UserSecret("case", {
  "secretName": "thermite-test-secret-name",
  "value": valueSecret
})

return {}
