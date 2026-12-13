// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for github.repos.BranchProtection, made up from GitHub's description by scripts/factory.

const github = thermite.plugin("./plugins/github", {})

const repo = github.Repository("parent-repository", { private: true, autoInit: true, description: "made by thermite's tests, which delete it again" })

const made = github.repos.BranchProtection("case", {
  "repository": repo.name,
  "branch": "thermite-test-branch",
  "requiredStatusChecks": {
    "strict": true,
    "contexts": [
      "thermite-test"
    ]
  },
  "enforceAdmins": false,
  "requiredPullRequestReviews": {},
  "restrictions": {
    "users": [
      "thermite-test"
    ],
    "teams": [
      "thermite-test"
    ]
  }
})

return {}
