// A case: a user of a user pool, made by an administrator, its invitation never sent, free until it signs in.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const pool = aws.cognito.UserPool("people", { tags })
aws.cognito.User("ada", { userPoolId: pool.id, username: "thermite-test-ada", attributes: { email: "ada@example.com" }, messageAction: "SUPPRESS" })

return {}
