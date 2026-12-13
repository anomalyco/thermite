// A case of "thermite plugin test" for cloudflare.gateway.Pacfile.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.gateway.Pacfile("case", {
  "name": "thermite-test-pacfile",
  "description": "thermite test pac file",
  "contents": "function FindProxyForURL(url, host) { return \"PROXY 127.0.0.1:3128\"; }"
})

return { id: made.id }
