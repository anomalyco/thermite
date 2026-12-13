// A case of "thermite plugin test": a role thermite names, that Lambda may assume, with a tag. With --live it is made
// in the dev account under a name that starts with thermite-test-, and deleted again.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const role = aws.iam.Role("role", {
  assumeRolePolicy: JSON.stringify({
    Version: "2012-10-17",
    Statement: [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }],
  }),
  description: "made by thermite's tests, which delete it again",
  tags: { "thermite:test": "true" },
})

return { arn: role.arn, name: role.name }
