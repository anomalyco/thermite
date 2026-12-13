// A case: a VPC's network ACL and egress-only gateway, a managed prefix list and a launch template, all free.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const vpc = aws.ec2.Vpc("aclvpc", { cidrBlock: "10.42.0.0/16", tags: { "thermite:test": "true" } })
aws.ec2.NetworkAcl("acl", { vpcId: vpc.id, tags })
aws.ec2.EgressOnlyInternetGateway("egress", { vpcId: vpc.id, tags })
aws.ec2.VpcEndpoint("s3", { vpcId: vpc.id, serviceName: "com.amazonaws.us-east-1.s3", vpcEndpointType: "Gateway", tags })
aws.ec2.ManagedPrefixList("office", { addressFamily: "IPv4", maxEntries: 5 })
aws.ec2.LaunchTemplate("web", { instanceType: "t3.micro" })

return {}
