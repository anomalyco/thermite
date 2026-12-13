const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const parameter = aws.ssm.Parameter("setting", { type: "String", value: "two", tags: { "thermite:test": "true", "thermite:case": "ssm" } })

return { arn: parameter.arn }
