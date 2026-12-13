// Step 3: the stack that owns the bucket from now on adopts it.
const aws = thermite.plugin("../plugins/fake", { account: "111111111111", region: "us-east-1" })
const bucket = aws.s3.Bucket("legacy", { bucketName: "legacy-assets" }, { adopt: "legacy-assets", protect: true })
return { bucket: bucket.name }
