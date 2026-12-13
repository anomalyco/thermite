// A case of "thermite plugin test" for cloudflare.workers.ObservabilityIssueAutomation.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.workers.ObservabilityIssueAutomation("case", {
  name: "thermite-test-issue-automation",
  policyId: "thermite-test-policy",
  afterOccurrences: 7,
  enabled: true
})

return { id: made.id }
