// Data that has to outlive its stack.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

aws.s3.Bucket("pii-exports", { versioning: true }, { retain: true })

return {}
