// A case: a NAT gateway with an Elastic IP in the public subnet of a VPC, kept for the minutes the test takes.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const vpc = aws.ec2.Vpc("natvpc", { cidrBlock: "10.43.0.0/16", tags })
const gateway = aws.ec2.InternetGateway("natgateway", { vpcId: vpc.id, tags })
const subnet = aws.ec2.Subnet("natpublic", { vpcId: vpc.id, cidrBlock: "10.43.1.0/24", availabilityZone: "us-east-1a", tags })
const ip = aws.ec2.Eip("nat", { tags })
aws.ec2.NatGateway("nat", { subnetId: subnet.id, allocationId: ip.allocationId, connectivityType: "public", tags: { ...tags, team: "one" } }, { dependsOn: [gateway] })

return { ip: ip.publicIp }
