// The update of the case queues.Queue: messages wait five seconds before they are delivered.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const queue = cloudflare.queues.Queue("case", { settings: { deliveryDelay: 5, messageRetentionPeriod: 345600 } })

return { id: queue.id, name: queue.queueName }
