// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for github.teams.Membership, made up from GitHub's description by scripts/factory.

const github = thermite.plugin("./plugins/github", { owner: "thermite-fake-org" })

const parentTeam = github.teams.Team("parentteam", {})

const made = github.teams.Membership("case", {
  "teamSlug": parentTeam.id,
  "username": "thermite-test-username",
  "role": "member"
})

return {}
