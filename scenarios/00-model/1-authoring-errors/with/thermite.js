// A small program. Every other folder of this check is this program with one mistake in it.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const vpc = aws.ec2.Vpc("main", { cidrBlock: "10.0.0.0/16" })
const subnet = aws.ec2.Subnet("a", { vpcId: vpc.id, availabilityZone: "us-east-1a", cidrBlock: "10.0.0.0/24" })
const west = aws.with({ region: "us-west-2" })
west.ec2.Vpc("west", { cidrBlock: "10.1.0.0/16" })

return { vpc: vpc.id, subnet: subnet.id }
