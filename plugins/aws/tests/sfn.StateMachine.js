// A case: a state machine of one Pass state, and the role it runs as.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const role = aws.iam.Role("flow", { assumeRolePolicy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Principal: { Service: "states.amazonaws.com" }, Action: "sts:AssumeRole" }] }), tags: { "thermite:test": "true" } })
aws.sfn.StateMachine("flow", {
  roleArn: role.arn,
  definition: JSON.stringify({ StartAt: "Hello", States: { Hello: { Type: "Pass", Result: "hello", End: true } } }),
  tags: { "thermite:test": "true" },
})
aws.sfn.Activity("work", { tags: { "thermite:test": "true" } })

return {}
