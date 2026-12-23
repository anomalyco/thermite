// A case of "thermite plugin test": a Worker with static assets uploaded via assets-upload-session.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const worker = cloudflare.workers.Script("site", {
  content: "export default { fetch(req, env) { return env.ASSETS.fetch(req) } }",
  main: "index.js",
  assets: thermite.asset("./plugins/cloudflare/tests/assets-v1"),
  assetsConfig: { runWorkerFirst: true },
  bindings: { ASSETS: { type: "assets" } },
  compatibilityDate: "2026-11-01",
})

return { worker: worker.name }
