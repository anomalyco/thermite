// A case of "thermite plugin test" for cloudflare.logpush.Job. Kept to the fake: Logpush is an Enterprise feature.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const random = thermite.plugin("thermite:random", {})
const secretKey = random.Password("secretkey", { length: 32, special: false }).result

const made = cloudflare.logpush.Job("case", {
  "name": "thermite-test-logpush-job",
  "dataset": "audit_logs",
  "destinationConf": `r2://thermite-test-logs/{DATE}?account-id=00000000000000000000000000000001&access-key-id=thermite-test-key&secret-access-key=${secretKey}`,
  "enabled": false,
  "maxUploadBytes": 5000000,
  "maxUploadIntervalSeconds": 30,
  "maxUploadRecords": 1000,
  "outputOptions": {
    "outputType": "ndjson",
    "timestampFormat": "rfc3339",
    "sampleRate": 1
  }
})

return { id: made.id }
