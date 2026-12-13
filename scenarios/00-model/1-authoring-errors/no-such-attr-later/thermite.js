// A small program. Every other folder of this check is this program with one mistake in it.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const vpc = aws.ec2.Vpc("main", { cidrBlock: "10.0.0.0/16" })
const id = vpc.idd
const zone = "us-east-1a"
const subnet = aws.ec2.Subnet("a", { vpcId: id, availabilityZone: zone, cidrBlock: "10.0.0.0/24" })

return { vpc: vpc.id, subnet: subnet.id }
