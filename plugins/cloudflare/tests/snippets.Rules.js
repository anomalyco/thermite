// A case of "thermite plugin test" for cloudflare.snippets.Rules: a rule runs a snippet, so the case declares one first.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const snippet = cloudflare.snippets.Snippet("parent-snippet", {
  zoneId: zone.id,
  snippetName: "thermite_test_snippet",
  metadata: { mainModule: "main.js" }
})

const made = cloudflare.snippets.Rules("case", {
  zoneId: zone.id,
  rules: [
    {
      expression: "(http.host eq \"thermite-test.dev.example.org\")",
      snippetName: "thermite_test_snippet"
    }
  ]
})

return {}
