// A case: a role, an inline policy of it, and a managed policy attached to it.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const role = aws.iam.Role("holder", { assumeRolePolicy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }] }), tags: { "thermite:test": "true" } })

aws.iam.RolePolicy("inline", {
  role: role.name,
  policy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Action: "logs:CreateLogGroup", Resource: "*" }] }),
})

aws.iam.RolePolicyAttachment("basic", { role: role.name, policyArn: "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole" })

return { role: role.name }
