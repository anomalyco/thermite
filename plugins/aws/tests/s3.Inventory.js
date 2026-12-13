// A case: a daily inventory of an empty bucket, in CSV, into another bucket: it lists no objects, so it costs nothing.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const source = aws.s3.Bucket("listed", { tags })
const reports = aws.s3.Bucket("reports", { tags })
aws.s3.Inventory("daily", {
  bucket: source.bucket,
  includedObjectVersions: "Current",
  schedule: { frequency: "Daily" },
  destination: { bucket: { bucketArn: reports.arn, format: "CSV" } },
})

return {}
