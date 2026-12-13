// A case of "thermite plugin test" for cloudflare.snippets.Snippets, Pulumi's second name for a zone's snippet: the
// same API as cloudflare.snippets.Snippet. Kept to the fake: the dev zone's Free plan has no snippets.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.snippets.Snippets("case", {
  zoneId: zone.id,
  snippetName: "thermite_test_snippets",
  metadata: { mainModule: "main.js" },
  mainJs: "export default { async fetch(request) { return fetch(request) } }",
})

return {}
