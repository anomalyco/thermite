// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for github.orgs.Ruleset, made up from GitHub's description by scripts/factory.

const github = thermite.plugin("./plugins/github", { owner: "thermite-fake-org" })

const made = github.orgs.Ruleset("case", {
  "target": "branch",
  "enforcement": "disabled",
  "rules": [
    {
      "type": "creation"
    }
  ]
})

return { id: made.id }
