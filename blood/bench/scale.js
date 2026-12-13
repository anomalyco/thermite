// Fixed slice of scenario 10-3: three availability zones, sixteen triples per zone.
const aws = thermite.plugin("./fake", { account: "111111111111", region: "us-east-1" })
const patient = { retry: { attempts: 8 } }
const zones = aws.ec2.findAvailabilityZones({ state: "available" }).slice(0, 3)
const vpc = aws.ec2.Vpc("main", { cidrBlock: "10.0.0.0/16" }, patient)
zones.forEach((zone, z) => {
  for (let n = 0; n < 16; n++) {
    const name = `${zone.name}-${n}`
    const subnet = aws.ec2.Subnet(name, {
      vpcId: vpc.id, availabilityZone: zone.name, cidrBlock: `10.0.${z * 16 + n}.0/24`,
    }, patient)
    const table = aws.ec2.RouteTable(name, { vpcId: vpc.id, routes: [] }, patient)
    aws.ec2.RouteTableAssociation(name, { subnetId: subnet.id, routeTableId: table.id }, patient)
  }
})
return { subnets: zones.length * 16 }
