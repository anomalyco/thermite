// A case: a VPC's flow log of rejected traffic, delivered to a log group by a role of its own; a VPC with nothing in
// it sends no traffic, so it is all free.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const vpc = aws.ec2.Vpc("logged", { cidrBlock: "10.52.0.0/16", tags })
const group = aws.cloudwatch.LogGroup("flows", { name: "thermite-test-flows", retentionInDays: 1, tags })
const role = aws.iam.Role("flows", {
  name: "thermite-test-flows",
  assumeRolePolicy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Principal: { Service: "vpc-flow-logs.amazonaws.com" }, Action: "sts:AssumeRole" }] }),
  tags,
})
aws.iam.RolePolicy("flows", {
  role: role.name,
  policy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Action: ["logs:CreateLogStream", "logs:PutLogEvents", "logs:DescribeLogGroups", "logs:DescribeLogStreams"], Resource: "*" }] }),
})
aws.ec2.FlowLog("rejected", { vpcId: vpc.id, trafficType: "REJECT", logDestinationType: "cloud-watch-logs", logDestination: group.arn, iamRoleArn: role.arn, maxAggregationInterval: 600, tags })

return {}
