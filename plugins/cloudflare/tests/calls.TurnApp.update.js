// A case of "thermite plugin test" for cloudflare.calls.TurnApp.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.calls.TurnApp("case", {
  "name": "thermite-test-turn-app-renamed"
})

return { id: made.id }
