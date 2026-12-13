// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.pages.Deployment, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentProject = cloudflare.pages.Project("parentproject", {
  "productionBranch": "main"
})

const made = cloudflare.pages.Deployment("case", {
  "projectName": parentProject.name
})

return { id: made.id }
