// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.access.UserPopulationUser, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentUserPopulation = cloudflare.access.UserPopulation("parentuserpopulation", {})

const made = cloudflare.access.UserPopulationUser("case", {
  "userPopulationId": parentUserPopulation.id,
  "displayName": "thermite-test-access-user-populations-user",
  "active": false
})

return { id: made.id }
