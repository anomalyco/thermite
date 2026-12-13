// A case: a set of DHCP options, and a VPC with a second IPv4 range, an IPv6 range of Amazon's, a subnet tagged on its own
// and a rule of a network ACL, all free.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
aws.ec2.VpcDhcpOptions("dns", { domainName: "thermite.internal", domainNameServers: ["AmazonProvidedDNS"], tags })
const vpc = aws.ec2.Vpc("ranges", { cidrBlock: "10.46.0.0/16", tags })
aws.ec2.VpcIpv4CidrBlockAssociation("second", { vpcId: vpc.id, cidrBlock: "10.47.0.0/16" })
aws.ec2.VpcIpv6CidrBlockAssociation("amazon", { vpcId: vpc.id, assignGeneratedIpv6CidrBlock: true })
const subnet = aws.ec2.Subnet("tagged", { vpcId: vpc.id, cidrBlock: "10.46.1.0/24" })
aws.ec2.Tag("test", { resourceId: subnet.id, key: "thermite:test", value: "true" })
const acl = aws.ec2.NetworkAcl("rules", { vpcId: vpc.id, tags })
aws.ec2.NetworkAclRule("https", { networkAclId: acl.id, ruleNumber: 100, egress: false, protocol: "6", ruleAction: "allow", cidrBlock: "0.0.0.0/0", fromPort: 443, toPort: 443 })

return {}
