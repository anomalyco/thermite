// A constructor every market's stack shares.
export function makeWeb(id, { aws, market }) {
  return thermite.component(id, () => {
    const zones = aws.ec2.findAvailabilityZones({ state: "available" })
    const vpc = aws.ec2.Vpc("main", { cidrBlock: "10.0.0.0/16", tags: { market, tier: "web" } })
    const subnets = zones.map((zone, index) =>
      aws.ec2.Subnet(`app-${zone.name}`, { vpcId: vpc.id, availabilityZone: zone.name, cidrBlock: `10.0.${index}.0/24` }),
    )
    return { vpcId: vpc.id, subnetIds: subnets.map((subnet) => subnet.id) }
  })
}
