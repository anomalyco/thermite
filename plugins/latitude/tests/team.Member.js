// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for latitude.team.Member, made up from Latitude.sh's description by scripts/factory.

const latitude = thermite.plugin("./plugins/latitude", {})

const made = latitude.team.Member("case", {
  "email": "thermite-test@example.com",
  "role": "owner"
})

return { id: made.id }
