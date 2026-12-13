// Two services that each need the other's URL. The cycle is broken by a resource that sets one side's
// environment after both URLs exist.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const role = aws.iam.Role("fn", { service: "lambda.amazonaws.com" })

const api = aws.lambda.Function("api", { code: thermite.asset("./api"), runtime: "nodejs24.x", handler: "index.handler", role: role.arn })
const apiUrl = aws.lambda.FunctionUrl("api-url", { functionName: api.name })

const web = aws.lambda.Function("web", {
  code: thermite.asset("./web"),
  runtime: "nodejs24.x",
  handler: "index.handler",
  role: role.arn,
  environment: { ORDERS_URL: apiUrl.url },
})
const webUrl = aws.lambda.FunctionUrl("web-url", { functionName: web.name })

// The api's side of the pair, set once the web URL exists.
aws.lambda.FunctionEnvironment("api-env", { functionName: api.name, variables: { WEB_URL: webUrl.url } })

return { api: apiUrl.url, web: webUrl.url }
