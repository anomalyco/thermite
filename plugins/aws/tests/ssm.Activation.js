// A case: an activation that registers machines outside AWS as managed nodes with a role, and an association that
// updates the SSM agent of whatever has a tag no node has.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const role = aws.iam.Role("managed", {
  assumeRolePolicy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Principal: { Service: "ssm.amazonaws.com" }, Action: "sts:AssumeRole" }] }),
  tags,
})
aws.ssm.Activation("hybrid", { description: "machines outside AWS", iamRole: role.name, registrationLimit: 1, tags })
aws.ssm.Association("agent", { name: "AWS-UpdateSSMAgent", targets: [{ key: "tag:thermite-test", values: ["no-such-node"] }], scheduleExpression: "rate(30 days)", tags })

return {}
