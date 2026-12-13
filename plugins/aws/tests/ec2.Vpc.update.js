const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const vpc = aws.ec2.Vpc("vpc", { cidrBlock: "10.42.0.0/16", enableDnsHostnames: false, enableDnsSupport: true, tags: { "thermite:test": "true", "thermite:case": "ec2" } })
const subnet = aws.ec2.Subnet("public", { vpcId: vpc.id, cidrBlock: "10.42.1.0/24", availabilityZone: "us-east-1a", mapPublicIpOnLaunch: false, tags: { "thermite:test": "true" } })
const gateway = aws.ec2.InternetGateway("gateway", { vpcId: vpc.id, tags: { "thermite:test": "true" } })
const table = aws.ec2.RouteTable("public", { vpcId: vpc.id, tags: { "thermite:test": "true" } })
aws.ec2.Route("default", { routeTableId: table.id, destinationCidrBlock: "0.0.0.0/0", gatewayId: gateway.id })
aws.ec2.RouteTableAssociation("public", { routeTableId: table.id, subnetId: subnet.id })
const group = aws.ec2.SecurityGroup("web", { vpcId: vpc.id, description: "made by the thermite tests", tags: { "thermite:test": "true" } })
aws.vpc.SecurityGroupIngressRule("https", { securityGroupId: group.id, ipProtocol: "tcp", fromPort: 443, toPort: 443, cidrIpv4: "0.0.0.0/0", tags: { "thermite:test": "true", "thermite:case": "ec2" } })

return { vpc: vpc.id }
