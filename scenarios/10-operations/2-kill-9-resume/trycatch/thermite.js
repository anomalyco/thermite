// Three components and a job service. The run that applies it gets killed half way.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const web = thermite.component("web", () => {
  const zones = aws.ec2.findAvailabilityZones({ state: "available" })
  const vpc = aws.ec2.Vpc("main", { cidrBlock: "10.0.0.0/16" })
  const subnet = aws.ec2.Subnet("app", { vpcId: vpc.id, availabilityZone: zones[0].name, cidrBlock: "10.0.0.0/24" })
  const group = aws.ec2.SecurityGroup("lb", { vpcId: vpc.id, description: "load balancer" })
  const balancer = aws.elb.LoadBalancer("main", { subnetIds: [subnet.id], securityGroupIds: [group.id] })
  const targets = aws.elb.TargetGroup("app", { vpcId: vpc.id, port: 8080 })
  aws.autoscaling.Group("app", { targetGroupArn: targets.arn, subnetIds: [subnet.id], desiredCapacity: 2, instanceType: "c7g.large" })
  return { dns: balancer.dnsName }
})

thermite.component("db", () => {
  aws.rds.Instance("main", { engine: "postgres", storageEncrypted: true, masterUsername: "app", manageMasterUserPassword: true })
})

thermite.component("edge", () => {
  const cdn = aws.cloudfront.Distribution("cdn", { aliases: ["shop.example"], origin: { domainName: web.dns } })
  aws.command.Command("purge", { run: ["purge", "/*"], env: { DISTRIBUTION: cdn.id }, triggers: ["build-2026-12-06"] })
})

const cluster = aws.ecs.Cluster("jobs", {})
const task = aws.ecs.TaskDefinition("jobs", { family: "jobs", image: "111111111111.dkr.ecr.us-east-1.fake.test/jobs@sha256:abc" })
// A declaration isn't an execution, so there is nothing here to catch: the catch block never runs.
try {
  aws.ecs.Service("jobs", { cluster: cluster.name, taskDefinition: task.arnWithRevision, desiredCount: 4 })
} catch (error) {
  aws.ecs.Service("jobs-fallback", { cluster: cluster.name, taskDefinition: task.arnWithRevision, desiredCount: 1 })
}

return { dns: web.dns }
