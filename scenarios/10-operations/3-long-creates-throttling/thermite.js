// About three hundred resources, a few of them slow, against an API that throttles.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

// Every resource takes the same option: the API throttles, and retries are a resource option (D5).
const patient = { retry: { attempts: 8 } }

const zones = aws.ec2.findAvailabilityZones({ state: "available" }).slice(0, 3)
const vpc = aws.ec2.Vpc("main", { cidrBlock: "10.0.0.0/16" }, patient)

const subnets = []
zones.forEach((zone, z) => {
  for (let n = 0; n < 32; n++) {
    const name = `${zone.name}-${n}`
    const subnet = aws.ec2.Subnet(name, { vpcId: vpc.id, availabilityZone: zone.name, cidrBlock: `10.0.${z * 32 + n}.0/24` }, patient)
    const table = aws.ec2.RouteTable(name, { vpcId: vpc.id, routes: [] }, patient)
    aws.ec2.RouteTableAssociation(name, { subnetId: subnet.id, routeTableId: table.id }, patient)
    subnets.push(subnet)
  }
})
zones.forEach((zone, z) => {
  const address = aws.ec2.Eip(`nat-${zone.name}`, {}, patient)
  aws.ec2.NatGateway(zone.name, { subnetId: subnets[z * 32].id, allocationId: address.allocationId }, patient)
})

const cert = aws.acm.Certificate("apex", { domainName: "shop.example", validationMethod: "DNS" }, patient)
const cdn = aws.cloudfront.Distribution("cdn", { aliases: ["shop.example"], certificateArn: cert.arn, origin: { domainName: "origin.shop.example" } }, patient)
aws.command.Command("purge", { run: ["purge", "/*"], env: { DISTRIBUTION: cdn.id }, triggers: ["build-2026-12-06"] }, { retry: { attempts: 5 } })
aws.rds.Instance("main", { engine: "postgres", multiAz: true, masterUsername: "app", manageMasterUserPassword: true }, patient)

return { subnets: subnets.length }
