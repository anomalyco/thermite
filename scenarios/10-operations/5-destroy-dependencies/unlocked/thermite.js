// A stack with the usual things that make a destroy hard.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const vpc = aws.ec2.Vpc("main", { cidrBlock: "10.0.0.0/16" })
const subnet = aws.ec2.Subnet("private", { vpcId: vpc.id, availabilityZone: "us-east-1a", cidrBlock: "10.0.1.0/24" })
const address = aws.ec2.Eip("nat", {})
aws.ec2.NatGateway("nat", { subnetId: subnet.id, allocationId: address.allocationId })

const site = thermite.component("site", () => {
  const bucket = aws.s3.Bucket("assets", { versioning: true })
  aws.s3.Sync("assets", { bucket: bucket.name, source: thermite.asset("./site"), prefix: "" })
  const group = aws.ec2.SecurityGroup("lambda", { vpcId: vpc.id, description: "render function" })
  const role = aws.iam.Role("render", { service: "lambda.amazonaws.com" })
  const fn = aws.lambda.Function("render", { code: thermite.asset("./fn"), runtime: "nodejs24.x", handler: "index.handler", role: role.arn, vpcConfig: { subnetIds: [subnet.id], securityGroupIds: [group.id] } })
  const cdn = aws.cloudfront.Distribution("cdn", { aliases: ["shop.example"], origin: { bucket: bucket.regionalDomainName } })
  aws.dns.Record("www", { zoneId: "zone-shop", type: "CNAME", name: "www", content: cdn.domainName })
  return { fn: fn.arn }
})

aws.rds.Instance("main", { engine: "postgres", deletionProtection: false, masterUsername: "app", manageMasterUserPassword: true }, { protect: false })

return { fn: site.fn }
