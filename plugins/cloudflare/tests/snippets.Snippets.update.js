// The update of the case snippets.Snippets: another main module, in place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.snippets.Snippets("case", {
  zoneId: zone.id,
  snippetName: "thermite_test_snippets",
  metadata: { mainModule: "main.js" },
  mainJs: "export default { async fetch(request) { const response = await fetch(request); return response } }",
})

return {}
