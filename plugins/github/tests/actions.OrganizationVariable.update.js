// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for github.actions.OrganizationVariable, made up from GitHub's description by scripts/factory.

const github = thermite.plugin("./plugins/github", { owner: "thermite-fake-org" })

const made = github.actions.OrganizationVariable("case", {
  "value": "thermite-test-updated",
  "visibility": "all"
})

return { id: made.id }
