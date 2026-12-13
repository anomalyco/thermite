// A case of "thermite plugin test" for cloudflare.calls.SfuApp.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.calls.SfuApp("case", {
  "name": "thermite-test-sfu-app-renamed"
})

return { id: made.id }
