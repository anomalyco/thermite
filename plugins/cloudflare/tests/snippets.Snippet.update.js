// The update of the case snippets.Snippet: the snippet's code says something else, in place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.snippets.Snippet("case", {
  "zoneId": zone.id,
  "snippetName": "thermite_test_snippet",
  "metadata": {
    "mainModule": "main.js"
  },
  "mainJs": "export default { async fetch(request) { const response = await fetch(request); return new Response(response.body, response) } }"
})

return {}
