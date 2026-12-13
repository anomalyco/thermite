// A case: two addresses of a VPC's subnet registered with a target group no load balancer uses, all free.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const vpc = aws.ec2.Vpc("targets", { cidrBlock: "10.50.0.0/16", tags })
const subnet = aws.ec2.Subnet("targets", { vpcId: vpc.id, cidrBlock: "10.50.1.0/24", tags })
const group = aws.lb.TargetGroup("ips", { targetType: "ip", port: 80, protocol: "HTTP", vpcId: vpc.id, tags })
aws.lb.TargetGroupAttachment("first", { targetGroupArn: group.arn, targetId: "10.50.1.10", port: 80 }, { dependsOn: [subnet] })
aws.alb.TargetGroupAttachment("second", { targetGroupArn: group.arn, targetId: "10.50.1.11", port: 80 }, { dependsOn: [subnet] })

return {}
