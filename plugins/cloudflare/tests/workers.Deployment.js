// A case of "thermite plugin test" for cloudflare.workers.Deployment: a worker with a version, deployed at 100%.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const worker = cloudflare.workers.Worker("parent-worker", {
  name: "thermite-test-deployment-worker",
  logpush: false,
  observability: {},
  subdomain: {},
  tags: [],
  tailConsumers: [],
})

const version = cloudflare.workers.Version("parent-version", {
  workerId: worker.id,
  compatibilityDate: "2026-11-01",
  mainModule: "index.js",
  modules: [{ name: "index.js", contentType: "application/javascript+module", contentBase64: "ZXhwb3J0IGRlZmF1bHQgeyBmZXRjaCgpIHsgcmV0dXJuIG5ldyBSZXNwb25zZSgib2siKSB9IH0=" }],
})

const made = cloudflare.workers.Deployment("case", {
  scriptName: worker.name,
  strategy: "percentage",
  versions: [{ percentage: 100, versionId: version.id }],
})

return { id: made.id }
