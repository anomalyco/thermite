// The update of the case pages.Project: the build command changes in place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const project = cloudflare.pages.Project("case", {
  name: "thermite-test-pages-project",
  productionBranch: "main",
  buildConfig: { buildCommand: "npm run build:prod", destinationDir: "dist" },
})

return { id: project.id, name: project.name }
