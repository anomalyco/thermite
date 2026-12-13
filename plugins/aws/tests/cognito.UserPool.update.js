const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const pool = aws.cognito.UserPool("users", { tags: { "thermite:test": "true" } })
aws.cognito.UserPoolClient("web", { userPoolId: pool.id, accessTokenValidity: 2 })
aws.cognito.ResourceServer("api", { userPoolId: pool.id, identifier: "https://api.thermite.test", scopes: [{ scopeName: "read", scopeDescription: "reads it all" }] })

return { pool: pool.id }
