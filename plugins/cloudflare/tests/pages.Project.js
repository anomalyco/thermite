// A case of "thermite plugin test" for cloudflare.pages.Project: a Pages project with no source and a build command.
// Its update changes the build command in place. Against Cloudflare itself, with --live, it is made in the example account.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const project = cloudflare.pages.Project("case", {
  name: "thermite-test-pages-project",
  productionBranch: "main",
  buildConfig: { buildCommand: "npm run build", destinationDir: "dist" },
})

return { id: project.id, name: project.name }
