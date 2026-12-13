// A case of "thermite plugin test" for cloudflare.dex.Rule.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.dex.Rule("case", {
  "name": "thermite-test-dex-rule",
  "match": "os.name in {\"macos\" \"windows\"}",
  "description": "thermite-test-description-updated"
})

return { id: made.id }
