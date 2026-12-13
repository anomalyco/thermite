// The shared network. Application stacks read its outputs.
const aws = thermite.plugin("../plugins/fake", { account: "111111111111", region: "us-east-1" })

const vpc = aws.ec2.Vpc("main", { cidrBlock: "10.0.0.0/16" })
const subnets = ["us-east-1a", "us-east-1b"].map((zone, index) =>
  aws.ec2.Subnet(`public-${zone}`, { vpcId: vpc.id, availabilityZone: zone, cidrBlock: `10.0.${index}.0/24` }),
)
const db = aws.rds.Instance("main", { engine: "postgres", masterUsername: "app", manageMasterUserPassword: true, subnetIds: subnets.map((subnet) => subnet.id) })

return { vpcId: vpc.id, publicSubnetIds: subnets.map((subnet) => subnet.id), dbEndpoint: db.endpoint }
