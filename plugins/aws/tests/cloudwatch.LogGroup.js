// A case: a log group thermite names, kept for a week.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const group = aws.cloudwatch.LogGroup("logs", { retentionInDays: 7, tags: { "thermite:test": "true" } })

return { arn: group.arn }
