// A case: a client's API key on a usage plan, and a REST API that validates request bodies.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const key = aws.apigateway.ApiKey("client", { description: "a client's key", tags })
const plan = aws.apigateway.UsagePlan("basic", { description: "the basic plan", tags })
aws.apigateway.UsagePlanKey("client", { keyId: key.id, keyType: "API_KEY", usagePlanId: plan.id })
const api = aws.apigateway.RestApi("validated", { description: "with a validator", tags })
aws.apigateway.RequestValidator("body", { restApi: api.id, validateRequestBody: true, validateRequestParameters: false })

return {}
