// A case of "thermite plugin test" for cloudflare.webAnalytics.Site: a Web Analytics site for a gray-clouded host under dev.example.org (the zone already has a site of its own).

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.webAnalytics.Site("case", {
  host: "thermite-test-wa2.dev.example.org",
  autoInstall: false
})

return { id: made.id }
