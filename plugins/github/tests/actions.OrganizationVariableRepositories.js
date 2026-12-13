// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for github.actions.OrganizationVariableRepositories, made up from GitHub's description by scripts/factory.

const github = thermite.plugin("./plugins/github", { owner: "thermite-fake-org" })

const parentOrganizationVariable = github.actions.OrganizationVariable("parentorganizationvariable", {
  "value": "thermite-test",
  "visibility": "all"
})

const made = github.actions.OrganizationVariableRepositories("case", {
  "name": parentOrganizationVariable.name,
  "selectedRepositoryIds": [
    1
  ]
})

return {}
