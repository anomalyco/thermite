// The stack that owns the legacy bucket today.
const aws = thermite.plugin("../plugins/fake", { account: "111111111111", region: "us-east-1" })
const bucket = aws.s3.Bucket("legacy", { bucketName: "legacy-assets" }, { adopt: "legacy-assets" })
return { bucket: bucket.name }
