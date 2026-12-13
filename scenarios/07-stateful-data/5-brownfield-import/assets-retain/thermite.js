// Moving the bucket to another stack, step 1: retain it, so leaving this program doesn't delete it.
const aws = thermite.plugin("../plugins/fake", { account: "111111111111", region: "us-east-1" })
const bucket = aws.s3.Bucket("legacy", { bucketName: "legacy-assets" }, { adopt: "legacy-assets", retain: true })
return { bucket: bucket.name }
