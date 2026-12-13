// A case: a composite alarm over a metric alarm, each a fraction of a cent for the minutes they are kept.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
aws.cloudwatch.MetricAlarm("cpu", {
  name: "thermite-test-cpu",
  comparisonOperator: "GreaterThanThreshold",
  evaluationPeriods: 1,
  metricName: "CPUUtilization",
  namespace: "AWS/EC2",
  period: 300,
  statistic: "Average",
  threshold: 90,
  tags,
})
aws.cloudwatch.CompositeAlarm("any", { alarmName: "thermite-test-any", alarmRule: "ALARM(\"thermite-test-cpu\")", actionsEnabled: false, tags })

return {}
