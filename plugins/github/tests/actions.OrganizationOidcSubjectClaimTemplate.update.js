// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for github.actions.OrganizationOidcSubjectClaimTemplate, made up from GitHub's description by scripts/factory.

const github = thermite.plugin("./plugins/github", { owner: "thermite-fake-org" })

const made = github.actions.OrganizationOidcSubjectClaimTemplate("case", {
  "includeClaimKeys": [
    "thermite-test"
  ],
  "useImmutableSubject": false
})

return {}
