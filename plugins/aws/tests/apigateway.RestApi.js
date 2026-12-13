// A case: a REST API with a mock GET at /hello that answers 200, deployed to a stage.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const api = aws.apigateway.RestApi("rest", { description: "a mock", tags })
const hello = aws.apigateway.Resource("hello", { restApi: api.id, parentId: api.rootResourceId, pathPart: "hello" })
const method = aws.apigateway.Method("hello", { restApi: api.id, resourceId: hello.id, httpMethod: "GET", authorization: "NONE" })
const integration = aws.apigateway.Integration("hello", {
  restApi: api.id,
  resourceId: hello.id,
  httpMethod: "GET",
  type: "MOCK",
  requestTemplates: { "application/json": JSON.stringify({ statusCode: 200 }) },
}, { dependsOn: [method] })
const answer = aws.apigateway.MethodResponse("hello", { restApi: api.id, resourceId: hello.id, httpMethod: "GET", statusCode: "200" }, { dependsOn: [method] })
aws.apigateway.IntegrationResponse("hello", {
  restApi: api.id,
  resourceId: hello.id,
  httpMethod: "GET",
  statusCode: "200",
  responseTemplates: { "application/json": JSON.stringify({ message: "hello" }) },
}, { dependsOn: [integration, answer] })
const deployment = aws.apigateway.Deployment("first", { restApi: api.id, description: "the first" }, { dependsOn: [integration] })
aws.apigateway.Stage("live", { restApi: api.id, deployment: deployment.id, stageName: "live", tags })

return {}
