// The same role after an edit: another description, a longer session and another tag, all changed in place.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const role = aws.iam.Role("role", {
  assumeRolePolicy: JSON.stringify({
    Version: "2012-10-17",
    Statement: [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }],
  }),
  description: "made by thermite's tests, and changed",
  maxSessionDuration: 7200,
  tags: { "thermite:test": "true", "thermite:case": "iam.Role" },
})

return { arn: role.arn, name: role.name }
