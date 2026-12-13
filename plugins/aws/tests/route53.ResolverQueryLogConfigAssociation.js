// A case: a VPC's DNS queries logged to a log group by Route 53 Resolver, a few bytes in a test's minutes.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const vpc = aws.ec2.Vpc("logged", { cidrBlock: "10.51.0.0/16", tags })
const group = aws.cloudwatch.LogGroup("vpcqueries", { retentionInDays: 1, tags })
const config = aws.route53.ResolverQueryLogConfig("vpcqueries", { destinationArn: "arn:aws:logs:us-east-1:123456789012:log-group:" + group.name, tags })
aws.route53.ResolverQueryLogConfigAssociation("vpcqueries", { resolverQueryLogConfigId: config.id, resourceId: vpc.id })

return {}
