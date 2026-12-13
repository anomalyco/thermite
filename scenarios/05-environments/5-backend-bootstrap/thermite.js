// The stack that creates the backend every other stack's state will live in. Its own state is local.
const state = thermite.plugin("./plugins/fake", { account: "999999999999", region: "us-east-1" })

const deployers = ["arn:fake:iam::111111111111:role/deploy", "arn:fake:iam::222222222222:role/deploy"]

const bucket = state.s3.Bucket("journal", { versioning: true, blockPublicAccess: true })
const key = state.kms.Key("journal-key", { enableKeyRotation: true, deletionWindowInDays: 30 })
const locks = state.dynamodb.Table("lock", { hashKey: "stackId", sortKey: "stage", billingMode: "PAY_PER_REQUEST" })
state.s3.BucketPolicy("acl", {
  bucket: bucket.name,
  policy: { principals: deployers, key: key.arn, actions: ["s3:GetObject", "s3:PutObject"] },
})

return { bucketName: bucket.name, keyArn: key.arn, tableName: locks.name }
