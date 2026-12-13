// A case: a VPC's DNS Firewall settings and its DNSSEC validation, both free.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const vpc = aws.ec2.Vpc("resolver", { cidrBlock: "10.49.0.0/16", tags })
aws.route53.ResolverFirewallConfig("resolver", { resourceId: vpc.id, firewallFailOpen: "ENABLED" })
aws.route53.ResolverDnsSecConfig("resolver", { resourceId: vpc.id })

return {}
