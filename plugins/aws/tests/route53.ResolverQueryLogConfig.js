// A case: where Route 53 Resolver would log a VPC's DNS queries, a log group, with no VPC that sends any.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const group = aws.cloudwatch.LogGroup("resolver", { retentionInDays: 1, tags })
aws.route53.ResolverQueryLogConfig("queries", { destinationArn: "arn:aws:logs:us-east-1:123456789012:log-group:" + group.name, tags })

return {}
