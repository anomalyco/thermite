// A case of "thermite plugin test" for latitude.team.Tag: a tag of the team's. Latitude.sh has no read of one tag: the plugin reads it in the team's list. It costs nothing, and scripts/latitude/live.sh runs it
// against Latitude.sh itself with an API key of the team (LATITUDESH_AUTH_TOKEN).

const latitude = thermite.plugin("./plugins/latitude", {})

const made = latitude.team.Tag("case", { name: "thermite-test-tag", description: "made by thermite's tests, and recolored", color: "#0000ff" })

return { id: made.id }
