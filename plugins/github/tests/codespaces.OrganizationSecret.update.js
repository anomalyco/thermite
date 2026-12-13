// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for github.codespaces.OrganizationSecret, made up from GitHub's description by scripts/factory.

const github = thermite.plugin("./plugins/github", { owner: "thermite-fake-org" })

const random = thermite.plugin("thermite:random", {})
const valueSecret = random.Password("value", { length: 32 }).result

const made = github.codespaces.OrganizationSecret("case", {
  "secretName": "thermite-test-secret-name",
  "visibility": "private",
  "value": valueSecret
})

return {}
