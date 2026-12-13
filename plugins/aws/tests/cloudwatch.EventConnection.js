// A case: an EventBridge connection to an API by its key, a destination of the API's, and an archive of the default
// bus's events.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const connection = aws.cloudwatch.EventConnection("hook", { description: "a webhook's key", authorizationType: "API_KEY", authParameters: { apiKey: { key: "x-api-key", value: "not-a-secret" } } })
aws.cloudwatch.EventApiDestination("hook", { connectionArn: connection.arn, httpMethod: "POST", invocationEndpoint: "https://example.com/hook", invocationRateLimitPerSecond: 1, description: "a webhook" })
aws.cloudwatch.EventArchive("archive", { description: "a day of the default bus", eventSourceArn: "arn:aws:events:us-east-1:123456789012:event-bus/default", retentionDays: 1, eventPattern: JSON.stringify({ source: ["thermite.test"] }) })

return {}
