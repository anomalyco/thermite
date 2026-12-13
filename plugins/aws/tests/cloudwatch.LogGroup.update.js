const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const group = aws.cloudwatch.LogGroup("logs", { retentionInDays: 14, tags: { "thermite:test": "true", "thermite:case": "logs" } })

return { arn: group.arn }
