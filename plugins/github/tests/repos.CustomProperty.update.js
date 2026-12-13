// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for github.repos.CustomProperty, made up from GitHub's description by scripts/factory.

const github = thermite.plugin("./plugins/github", {})

const repo = github.Repository("parent-repository", { private: true, autoInit: true, description: "made by thermite's tests, which delete it again" })

const made = github.repos.CustomProperty("case", {
  "repository": repo.name,
  "properties": [
    {
      "propertyName": "thermite-test-propertyname-updated",
      "value": "thermite-test"
    }
  ]
})

return {}
