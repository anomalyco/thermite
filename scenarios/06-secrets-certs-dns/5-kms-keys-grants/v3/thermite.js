// One customer-managed key for logs and objects, with a grant for the logs service.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const key = aws.kms.Key(
  "log-enc",
  {
    description: "logs and blobs",
    enableKeyRotation: true,
    deletionWindowInDays: 30,
    policy: { admins: ["arn:fake:iam::111111111111:role/deploy"], services: ["logs.us-east-1.amazonaws.com"] },
  },
  { protect: false },
)
aws.kms.Alias("log-enc", { targetKeyId: key.id, aliasName: "alias/log-enc" })
// A grant is append-only: changing its operations retires it and issues a new one, which the plan shows as a replace.
const grant = aws.kms.Grant("cw-logs", { keyId: key.id, granteePrincipal: "logs.us-east-1.amazonaws.com", operations: ["Encrypt", "Decrypt", "GenerateDataKey"] })
aws.logs.Group("app", { kmsKeyId: key.arn, retentionDays: 30 })
aws.s3.Bucket("blobs", { encryptionKeyId: key.arn })

return { key: key.arn, grantToken: grant.grantToken }
