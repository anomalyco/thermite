// A case: an Auto Scaling group of no instances, of the newest Amazon Linux in a launch template, in a subnet.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const image = aws.ec2.getAmi({ owners: ["amazon"], filters: { name: "al2023-ami-2023*-x86_64", state: "available" } })
const vpc = aws.ec2.Vpc("scaled", { cidrBlock: "10.41.0.0/16", tags })
const subnet = aws.ec2.Subnet("scaled", { vpcId: vpc.id, cidrBlock: "10.41.1.0/24", tags })
const template = aws.ec2.LaunchTemplate("scaled", { name: "thermite-test-scaled", imageId: image.id, instanceType: "t3.micro" })
aws.autoscaling.Group("scaled", { minSize: 0, maxSize: 0, desiredCapacity: 0, vpcZoneIdentifiers: [subnet.id], launchTemplate: { name: "thermite-test-scaled", version: "$Latest" }, healthCheckGracePeriod: 60 }, { dependsOn: [template] })

return {}
