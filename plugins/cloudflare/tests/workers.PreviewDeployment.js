// A case of "thermite plugin test" for cloudflare.workers.PreviewDeployment: a worker with a preview, deployed with a module.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentWorker = cloudflare.workers.Worker("pd-worker", {
  logpush: false,
  observability: {},
  subdomain: {},
  tags: [],
  tailConsumers: [],
})

const parentPreview = cloudflare.workers.Preview("pd-preview", {
  workerId: parentWorker.id,
  logpush: false,
  observability: {},
  tags: [],
  tailConsumers: [],
})

const made = cloudflare.workers.PreviewDeployment("case", {
  workerId: parentWorker.id,
  previewId: parentPreview.id,
  compatibilityDate: "2026-11-01",
  mainModule: "index.js",
  modules: [{ name: "index.js", contentType: "application/javascript+module", contentBase64: "ZXhwb3J0IGRlZmF1bHQgeyBmZXRjaCgpIHsgcmV0dXJuIG5ldyBSZXNwb25zZSgib2siKSB9IH0=" }],
})

return { id: made.id }
