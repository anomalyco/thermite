// A case: the test's tag of a table, put on its own, as a tag of a table thermite didn't make would be.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const table = aws.dynamodb.Table("tagged", { billingMode: "PAY_PER_REQUEST", hashKey: "id", attributes: [{ name: "id", type: "S" }] })
aws.dynamodb.Tag("test", { resourceArn: table.arn, key: "thermite:test", value: "true" })

return {}
