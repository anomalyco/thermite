// A case of "thermite plugin test" for cloudflare.queues.Queue: a queue thermite names, with its delivery settings.
// Its update changes the delay in place. Against Cloudflare itself, with --live, it is made in the example account.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const queue = cloudflare.queues.Queue("case", { settings: { deliveryDelay: 0, messageRetentionPeriod: 345600 } })

return { id: queue.id, name: queue.queueName }
