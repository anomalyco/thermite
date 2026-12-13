// A case: a function that may call itself in a loop.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const role = aws.iam.Role("looping", { assumeRolePolicy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }] }), tags })
const fn = aws.lambda.Function("looping", { role: role.arn, runtime: "nodejs22.x", handler: "index.handler", code: thermite.asset("./plugins/aws/tests/fn"), timeout: 5, memorySize: 128, tags })
aws.lambda.FunctionRecursionConfig("loop", { functionName: fn.name, recursiveLoop: "Allow" })

return {}
