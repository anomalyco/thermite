// A case: a bucket thermite names, versioned, private, owned by the bucket owner, with a policy and an object.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const bucket = aws.s3.Bucket("bucket", { tags: { "thermite:test": "true" } })

aws.s3.BucketVersioning("versioning", { bucket: bucket.bucket, versioningConfiguration: { status: "Enabled" } })
aws.s3.BucketPublicAccessBlock("private", { bucket: bucket.bucket, blockPublicAcls: true, blockPublicPolicy: true, ignorePublicAcls: true, restrictPublicBuckets: true })
aws.s3.BucketOwnershipControls("ownership", { bucket: bucket.bucket, rule: { objectOwnership: "BucketOwnerEnforced" } })
aws.s3.BucketPolicy("policy", {
  bucket: bucket.bucket,
  policy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Sid: "tls", Effect: "Deny", Principal: "*", Action: "s3:*", Resource: [bucket.arn, bucket.arn + "/*"], Condition: { Bool: { "aws:SecureTransport": "false" } } }] }),
})
aws.s3.BucketObjectv2("hello", { bucket: bucket.bucket, key: "hello.txt", content: "hello from thermite", contentType: "text/plain" })

return { bucket: bucket.bucket }
