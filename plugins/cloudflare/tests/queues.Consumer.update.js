// The update of the case queues.Consumer: the batch size changes in place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const queue = cloudflare.queues.Queue("parent-queue", {})

const worker = cloudflare.workers.Script("parent-script", {
  name: "thermite-test-consumer-worker",
  content: "export default { async queue(batch) { batch.ackAll() } }",
  main: "index.js",
  compatibilityDate: "2026-11-01",
})

const made = cloudflare.queues.Consumer("case", {
  queueId: queue.id,
  type: "worker",
  scriptName: worker.name,
  settings: { batchSize: 20, maxRetries: 3 },
})

return { id: made.id }
