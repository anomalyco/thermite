// A case: a function of the folder tests/fn, zipped by the plugin, with a role, behind a public URL.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const role = aws.iam.Role("fn", { assumeRolePolicy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }] }), tags: { "thermite:test": "true" } })
aws.iam.RolePolicyAttachment("logs", { role: role.name, policyArn: "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole" })

const fn = aws.lambda.Function("fn", {
  role: role.arn,
  runtime: "nodejs22.x",
  handler: "index.handler",
  code: thermite.asset("./plugins/aws/tests/fn"),
  timeout: 5,
  memorySize: 128,
  environment: { variables: { GREETING: "hello" } },
  tags: { "thermite:test": "true" },
})

const url = aws.lambda.FunctionUrl("fn", { functionName: fn.name, authorizationType: "NONE" })
aws.lambda.Permission("url", { function: fn.name, action: "lambda:InvokeFunctionUrl", principal: "*", functionUrlAuthType: "NONE" })
aws.lambda.Permission("invoke", { function: fn.name, action: "lambda:InvokeFunction", principal: "*", invokedViaFunctionUrl: true })

return { url: url.functionUrl, arn: fn.arn }
