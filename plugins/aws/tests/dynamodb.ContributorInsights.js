// A case: a table whose most accessed and throttled keys Contributor Insights reports.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const table = aws.dynamodb.Table("watched", { billingMode: "PAY_PER_REQUEST", hashKey: "id", attributes: [{ name: "id", type: "S" }], tags })
aws.dynamodb.ContributorInsights("insights", { tableName: table.name })

return {}
