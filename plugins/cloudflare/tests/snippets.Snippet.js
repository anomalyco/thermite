// A case of "thermite plugin test" for cloudflare.snippets.Snippet, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.snippets.Snippet("case", {
  "zoneId": zone.id,
  "snippetName": "thermite_test_snippet",
  "metadata": {
    "mainModule": "main.js"
  },
  "mainJs": "export default { async fetch(request) { return fetch(request) } }"
})

return {}
