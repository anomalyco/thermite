// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for github.repos.Ruleset, made up from GitHub's description by scripts/factory.

const github = thermite.plugin("./plugins/github", {})

const repo = github.Repository("parent-repository", { private: true, autoInit: true, description: "made by thermite's tests, which delete it again" })

const made = github.repos.Ruleset("case", {
  "repository": repo.name,
  "target": "branch",
  "enforcement": "disabled",
  "rules": [
    {
      "type": "creation"
    }
  ]
})

return { id: made.id }
