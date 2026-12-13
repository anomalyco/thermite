// A case: a user pool's domain under amazoncognito.com.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const pool = aws.cognito.UserPool("domained", { tags })
aws.cognito.UserPoolDomain("domain", { domain: "thermite-test-example-dev-123456789012", userPoolId: pool.id })

return {}
