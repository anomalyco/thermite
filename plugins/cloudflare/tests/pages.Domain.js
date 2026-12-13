// A case of "thermite plugin test" for cloudflare.pages.Domain: a custom domain on a Pages project under dev.example.org.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentProject = cloudflare.pages.Project("parentproject", {
  name: "thermite-test-pages-domain",
  productionBranch: "main",
})

const made = cloudflare.pages.Domain("case", {
  projectName: parentProject.name,
  name: "thermite-test-pages-domain.dev.example.org",
})

return { id: made.id }
