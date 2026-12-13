// A case: a parameter thermite names.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const parameter = aws.ssm.Parameter("setting", { type: "String", value: "one", tags: { "thermite:test": "true" } })

return { arn: parameter.arn }
