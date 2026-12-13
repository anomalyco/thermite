// A case of "thermite plugin test" for cloudflare.workers.Version.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentWorker = cloudflare.workers.Worker("thermite-test-version-worker", {
  "logpush": false,
  "observability": {},
  "subdomain": {},
  "tags": [],
  "tailConsumers": []
})

const made = cloudflare.workers.Version("case", {
  "workerId": parentWorker.id,
  "mainModule": "index.js",
  "compatibilityDate": "2026-11-01",
  "modules": [
    {
      "name": "index.js",
      "contentType": "application/javascript+module",
      "contentBase64": "ZXhwb3J0IGRlZmF1bHQgeyBmZXRjaCgpIHsgcmV0dXJuIG5ldyBSZXNwb25zZSgib2siKSB9IH0="
    }
  ]
})

return { id: made.id }
