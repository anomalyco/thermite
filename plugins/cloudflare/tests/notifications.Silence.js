// A case of "thermite plugin test" for cloudflare.notifications.Silence: a silence of a policy made in the same case.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const policy = cloudflare.notifications.Policy("parent", {
  "name": "thermite-test-silence-policy",
  "alertType": "universal_ssl_event_type",
  "enabled": true,
  "mechanisms": { "email": [{ "id": "alex@example.org" }] }
})

const made = cloudflare.notifications.Silence("case", {
  "policyId": policy.id,
  "startTime": "2026-12-20T00:00:00Z",
  "endTime": "2026-12-21T00:00:00Z"
})

return { id: made.id }
