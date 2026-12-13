// The obvious program: each function names the other's URL.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const role = aws.iam.Role("fn", { service: "lambda.amazonaws.com" })
const api = aws.lambda.Function("api", { code: thermite.asset("./api"), runtime: "nodejs24.x", handler: "index.handler", role: role.arn, environment: { WEB_URL: webUrl.url } })
const web = aws.lambda.Function("web", { code: thermite.asset("./web"), runtime: "nodejs24.x", handler: "index.handler", role: role.arn, environment: { ORDERS_URL: apiUrl.url } })
const apiUrl = aws.lambda.FunctionUrl("api-url", { functionName: api.name })
const webUrl = aws.lambda.FunctionUrl("web-url", { functionName: web.name })

return { api: apiUrl.url, web: webUrl.url }
