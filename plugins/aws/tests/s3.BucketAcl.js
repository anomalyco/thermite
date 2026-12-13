// A case: a bucket's ACL, the private one, which the bucket takes once its ownership controls allow ACLs.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const bucket = aws.s3.Bucket("acl", { tags })
const ownership = aws.s3.BucketOwnershipControls("acl", { bucket: bucket.bucket, rule: { objectOwnership: "BucketOwnerPreferred" } })
aws.s3.BucketAcl("acl", { bucket: bucket.bucket, acl: "private" }, { dependsOn: [ownership] })

return {}
