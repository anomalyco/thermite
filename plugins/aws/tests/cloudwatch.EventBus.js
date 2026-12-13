// A case: an event bus of its own with a rule on it, and a stream of a log group.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const bus = aws.cloudwatch.EventBus("bus", { description: "made by the thermite tests", tags })
aws.cloudwatch.EventRule("onbus", { eventBusName: bus.name, eventPattern: JSON.stringify({ source: ["thermite.test"] }), tags })
aws.cloudwatch.EventBusPolicy("bus", {
  eventBusName: bus.name,
  policy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Sid: "account", Effect: "Allow", Principal: { AWS: "arn:aws:iam::123456789012:root" }, Action: "events:PutEvents", Resource: bus.arn }] }),
})

const logs = aws.cloudwatch.LogGroup("streams", { retentionInDays: 1, tags })
aws.cloudwatch.LogStream("stream", { logGroupName: logs.name })

return { bus: bus.arn }
