const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parent = cloudflare.workers.Worker("parentworker", {
  name: "thermite-test-preview-worker",
  logpush: false,
  observability: { enabled: false },
  subdomain: { enabled: false },
  tags: ["thermite-test"],
  tailConsumers: [],
})

const made = cloudflare.workers.Preview("case", {
  workerId: parent.id,
  name: "thermite-test-preview",
  logpush: false,
  observability: { enabled: false },
  tags: ["thermite-test"],
  tailConsumers: [],
})

return { id: made.id }
