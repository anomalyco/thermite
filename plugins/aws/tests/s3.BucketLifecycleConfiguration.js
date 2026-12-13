// A case: a bucket with its default encryption, lifecycle rules, CORS rules and website, each a resource of its own.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const bucket = aws.s3.Bucket("configured", { tags: { "thermite:test": "true" } })
aws.s3.BucketServerSideEncryptionConfiguration("configured", { bucket: bucket.bucket, rules: [{ applyServerSideEncryptionByDefault: { sseAlgorithm: "AES256" }, bucketKeyEnabled: true }] })
aws.s3.BucketLifecycleConfiguration("configured", { bucket: bucket.bucket, rules: [{ id: "expire", status: "Enabled", filter: { prefix: "logs/" }, expiration: { days: 30 } }] })
aws.s3.BucketCorsConfiguration("configured", { bucket: bucket.bucket, corsRules: [{ allowedMethods: ["GET"], allowedOrigins: ["https://example.com"], maxAgeSeconds: 3000 }] })
const site = aws.s3.BucketWebsiteConfiguration("configured", { bucket: bucket.bucket, indexDocument: { suffix: "index.html" }, errorDocument: { key: "error.html" } })

return { endpoint: site.websiteEndpoint }
