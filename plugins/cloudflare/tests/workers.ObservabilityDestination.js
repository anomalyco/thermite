// A case of "thermite plugin test" for cloudflare.workers.ObservabilityDestination.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.workers.ObservabilityDestination("case", {
  name: "thermite-test-obs-destination",
  configuration: {
    headers: {},
    logpushDataset: "opentelemetry-traces",
    type: "logpush",
    url: "https://example.com"
  },
  enabled: true,
  skipPreflightCheck: true
})

return { id: made.id }
