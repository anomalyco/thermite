// A case: a log group with a field index policy, a data protection policy and an anomaly detector, and a resource
// policy that lets Route 53 log into the account's log groups for it.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const group = aws.cloudwatch.LogGroup("indexed", { retentionInDays: 1, tags })
const arn = "arn:aws:logs:us-east-1:123456789012:log-group:" + group.name
aws.cloudwatch.LogIndexPolicy("index", { logGroupName: group.name, policyDocument: JSON.stringify({ Fields: ["eventName", "requestId"] }) })
aws.cloudwatch.LogDataProtectionPolicy("protection", {
  logGroupName: group.name,
  policyDocument: JSON.stringify({
    Name: "data-protection",
    Version: "2021-06-01",
    Statement: [
      { Sid: "audit", DataIdentifier: ["arn:aws:dataprotection::aws:data-identifier/EmailAddress"], Operation: { Audit: { FindingsDestination: {} } } },
      { Sid: "redact", DataIdentifier: ["arn:aws:dataprotection::aws:data-identifier/EmailAddress"], Operation: { Deidentify: { MaskConfig: {} } } },
    ],
  }),
})
aws.cloudwatch.LogAnomalyDetector("anomalies", { logGroupArnLists: [arn], evaluationFrequency: "FIFTEEN_MIN", anomalyVisibilityTime: 7, tags })
aws.cloudwatch.LogResourcePolicy("route53", {
  policyDocument: JSON.stringify({
    Version: "2012-10-17",
    Statement: [{ Effect: "Allow", Principal: { Service: "route53.amazonaws.com" }, Action: ["logs:CreateLogStream", "logs:PutLogEvents"], Resource: "arn:aws:logs:us-east-1:123456789012:log-group:/aws/route53/thermite-test-*" }],
  }),
})

return {}
