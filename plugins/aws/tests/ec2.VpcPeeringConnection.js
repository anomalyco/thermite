// A case: a peering request between two VPCs that nobody accepts, and a subnet with a range kept out of its addresses.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const left = aws.ec2.Vpc("left", { cidrBlock: "10.31.0.0/16", tags })
const right = aws.ec2.Vpc("right", { cidrBlock: "10.32.0.0/16", tags })
aws.ec2.VpcPeeringConnection("peering", { vpcId: left.id, peerVpcId: right.id, tags })
const subnet = aws.ec2.Subnet("reserved", { vpcId: left.id, cidrBlock: "10.31.1.0/24", tags })
aws.ec2.SubnetCidrReservation("reservation", { subnetId: subnet.id, cidrBlock: "10.31.1.0/28", reservationType: "explicit", description: "kept for appliances" })

return {}
