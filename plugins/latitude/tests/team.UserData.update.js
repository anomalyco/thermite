// A case of "thermite plugin test" for latitude.team.UserData: a first-boot script of the team's, which Latitude.sh takes and gives as base64. It costs nothing, and scripts/latitude/live.sh runs it
// against Latitude.sh itself with an API key of the team (LATITUDESH_AUTH_TOKEN).

const latitude = thermite.plugin("./plugins/latitude", {})

// "#cloud-config\npackages:\n  - curl\n", as base64.
const made = latitude.team.UserData("case", { description: "thermite-test-user-data", content: "I2Nsb3VkLWNvbmZpZwpwYWNrYWdlczoKICAtIGN1cmwK" })

return { id: made.id }
