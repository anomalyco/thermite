// A case: a dashboard, a saved Logs Insights query of a log group, and an X-Ray group of slow traces.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const logs = aws.cloudwatch.LogGroup("queried", { retentionInDays: 1, tags })
aws.cloudwatch.QueryDefinition("errors", { queryString: "fields @timestamp, @message | filter @message like /ERROR/", logGroupNames: [logs.name] })
aws.cloudwatch.Dashboard("ops", {
  dashboardName: "thermite-test-ops",
  dashboardBody: JSON.stringify({ widgets: [{ type: "text", x: 0, y: 0, width: 6, height: 2, properties: { markdown: "thermite test" } }] }),
})
aws.xray.Group("slow", { groupName: "thermite-test-slow", filterExpression: "responsetime > 5", tags })

return {}
