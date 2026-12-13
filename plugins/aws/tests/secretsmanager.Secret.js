// A case: a secret without a value, deleted without a recovery window.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const secret = aws.secretsmanager.Secret("token", { description: "made by the thermite tests", tags: { "thermite:test": "true" } })

return { secret: secret.arn }
