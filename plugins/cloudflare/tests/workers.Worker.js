const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.workers.Worker("case", {
  name: "thermite-test-worker",
  logpush: false,
  observability: { enabled: false },
  subdomain: { enabled: false },
  tags: ["thermite-test"],
  tailConsumers: [],
})

return { id: made.id, name: made.name }
