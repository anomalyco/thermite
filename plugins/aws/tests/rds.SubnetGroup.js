// A case: a DB subnet group and a cache subnet group over two subnets of a VPC.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const vpc = aws.ec2.Vpc("dbvpc", { cidrBlock: "10.44.0.0/16", tags: { "thermite:test": "true" } })
const a = aws.ec2.Subnet("dba", { vpcId: vpc.id, cidrBlock: "10.44.1.0/24", availabilityZone: "us-east-1a", tags: { "thermite:test": "true" } })
const b = aws.ec2.Subnet("dbb", { vpcId: vpc.id, cidrBlock: "10.44.2.0/24", availabilityZone: "us-east-1b", tags: { "thermite:test": "true" } })
aws.rds.SubnetGroup("db", { subnetIds: [a.id, b.id], description: "made by the thermite tests", tags: { "thermite:test": "true" } })
aws.elasticache.SubnetGroup("cache", { subnetIds: [a.id, b.id], description: "made by the thermite tests", tags: { "thermite:test": "true" } })

return {}
