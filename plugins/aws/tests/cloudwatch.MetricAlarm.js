// A case: an alarm on a queue's backlog, and a metric filter on a log group.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

aws.cloudwatch.MetricAlarm("backlog", {
  comparisonOperator: "GreaterThanThreshold",
  evaluationPeriods: 2,
  metricName: "ApproximateNumberOfMessagesVisible",
  namespace: "AWS/SQS",
  period: 300,
  statistic: "Average",
  threshold: 100,
  alarmDescription: "messages wait in the queue",
  dimensions: { QueueName: "thermite-test-backlog" },
  treatMissingData: "notBreaching",
  tags: { "thermite:test": "true" },
})

const logs = aws.cloudwatch.LogGroup("filtered", { retentionInDays: 1, tags: { "thermite:test": "true" } })
aws.cloudwatch.LogMetricFilter("errors", {
  logGroupName: logs.name,
  pattern: "ERROR",
  metricTransformation: { name: "Errors", namespace: "Thermite/Test", value: "1" },
})

return { logs: logs.name }
