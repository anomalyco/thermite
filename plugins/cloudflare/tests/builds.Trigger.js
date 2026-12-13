// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.builds.Trigger, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.builds.Trigger("case", {
  "gitRepository": {
    "branch": "thermite-test",
    "providerAccountId": "thermite-test",
    "providerAccountName": "thermite-test-provideraccountname",
    "providerType": "github",
    "repoId": "thermite-test",
    "repoName": "thermite-test-reponame"
  },
  "previewsBaseConfig": {
    "buildCommand": "thermite-test",
    "buildTokenUuid": "thermite-test",
    "deployCommand": "thermite-test"
  },
  "previewsEnabled": false,
  "productionSettings": {
    "buildCommand": "thermite-test",
    "buildTokenUuid": "thermite-test",
    "deployCommand": "thermite-test"
  }
})

return { id: made.id }
