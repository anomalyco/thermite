// A case: a bucket that logs its access into itself, with transfer acceleration, intelligent tiering and ABAC on, and
// a bucket whose requesters pay for their requests.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const bucket = aws.s3.Bucket("logged", { tags })
aws.s3.BucketLogging("logging", { bucket: bucket.bucket, targetBucket: bucket.bucket, targetPrefix: "logs/" })
aws.s3.BucketAccelerateConfiguration("accelerate", { bucket: bucket.bucket, status: "Enabled" })
aws.s3.BucketIntelligentTieringConfiguration("tiering", { bucket: bucket.bucket, status: "Enabled", tierings: [{ accessTier: "DEEP_ARCHIVE_ACCESS", days: 180 }] })
aws.s3.BucketAbac("abac", { bucket: bucket.bucket, abacStatus: { status: "Enabled" } })
const paying = aws.s3.Bucket("paying", { tags })
aws.s3.BucketRequestPaymentConfiguration("payer", { bucket: paying.bucket, payer: "Requester" })

return {}
