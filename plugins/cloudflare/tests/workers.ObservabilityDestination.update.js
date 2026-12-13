// The update of the case workers.ObservabilityDestination: the destination turned off, in place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.workers.ObservabilityDestination("case", {
  name: "thermite-test-obs-destination",
  configuration: {
    headers: {},
    logpushDataset: "opentelemetry-traces",
    type: "logpush",
    url: "https://example.com"
  },
  enabled: false,
  skipPreflightCheck: true
})

return { id: made.id }
