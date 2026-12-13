const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const key = aws.kms.Key("data", { description: "made again by the thermite tests", deletionWindowInDays: 7, tags: { "thermite:test": "true" } })
aws.kms.Alias("data", { name: "alias/thermite-test-data", targetKeyId: key.keyId })

return { key: key.arn }
