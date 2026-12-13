// A small network and a database. Nothing in this program changes during the scenario: the cloud does.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const vpc = aws.ec2.Vpc("main", { cidrBlock: "10.0.0.0/16" })
const gateway = aws.ec2.InternetGateway("main", { vpcId: vpc.id })
aws.ec2.SecurityGroup("web", { vpcId: vpc.id, description: "web tier", ingress: [{ cidr: "10.0.0.0/8", port: 443, protocol: "tcp" }] })
aws.ec2.RouteTable("public", { vpcId: vpc.id, routes: [{ destination: "10.0.0.0/16", target: "local" }, { destination: "0.0.0.0/0", target: gateway.id }] })
aws.rds.Instance("main", { engine: "postgres", instanceClass: "db.t4g.large", deletionProtection: true, masterUsername: "app", manageMasterUserPassword: true }, { protect: true })

return { vpcId: vpc.id }
