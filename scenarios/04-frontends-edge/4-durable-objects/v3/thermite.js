// A Worker with Durable Objects. A class that held data can be retired or renamed, never dropped.
const cloudflare = thermite.plugin("./plugins/fake", { account: "cf-anomaly", region: "global" })

const objects = cloudflare.workers.DurableNamespace("counter", {
  storage: "sqlite",
  classes: [{ name: "Session", state: "live" }, { name: "Hits", state: "retired" }],
})
const database = cloudflare.d1.Database("hits", { databaseName: "hits" })
// Legacy KV-backed data can't be deleted through the API: the row is dropped and the namespace is left alone.
const legacy = cloudflare.kv.Namespace("edge", { title: "edge-cache" }, { retain: true })

const bundle = cloudflare.build.Build("worker", { cwd: "./worker", command: ["npm", "run", "build"], inputs: [thermite.asset("./worker").hash], output: "dist" })
const worker = cloudflare.workers.Script(
  "app",
  {
    scriptName: "app",
    code: bundle.output,
    bindings: { COUNTER: objects.id, DB: database.id, CACHE: legacy.id },
    route: "anoma.ly/*",
  },
  { protect: true },
)

return { url: worker.workersDevUrl }
