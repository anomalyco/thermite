// A case: an origin access identity, as an S3 origin's reader before origin access control.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
aws.cloudfront.OriginAccessIdentity("reader", { comment: "thermite-test: reads the site's bucket" })

return {}
