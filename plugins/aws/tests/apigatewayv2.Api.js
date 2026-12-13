// A case: an HTTP API in front of a function: its integration, a route and the $default stage, and the permission
// that lets API Gateway invoke the function.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const role = aws.iam.Role("api", { assumeRolePolicy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }] }), tags })
const fn = aws.lambda.Function("api", { role: role.arn, runtime: "nodejs22.x", handler: "index.handler", code: thermite.asset("./plugins/aws/tests/fn"), tags })

const api = aws.apigatewayv2.Api("http", { protocolType: "HTTP", description: "made by the thermite tests", tags })
const integration = aws.apigatewayv2.Integration("fn", { apiId: api.id, integrationType: "AWS_PROXY", integrationUri: fn.arn, payloadFormatVersion: "2.0" })
aws.apigatewayv2.Route("hello", { apiId: api.id, routeKey: "GET /hello", target: `integrations/${integration.id}` })
aws.apigatewayv2.Stage("default", { apiId: api.id, name: "$default", autoDeploy: true, description: "made by the thermite tests", tags })
aws.lambda.Permission("api", { function: fn.name, action: "lambda:InvokeFunction", principal: "apigateway.amazonaws.com", sourceArn: `${api.executionArn}/*/*` })

return { url: api.apiEndpoint }
