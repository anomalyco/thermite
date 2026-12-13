// A secret is a handle: it can be passed along, and nothing can look at it.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const key = aws.secrets.getSecret({ id: "app/api" }).fields["apiKey"]
const role = aws.iam.Role("api", { service: "lambda.amazonaws.com" })
aws.secretsmanager.Secret("copy", { secretName: "app/copy", value: "sk_live_pasted_into_the_program" })
aws.lambda.Function("api", { code: thermite.asset("./fn"), runtime: "nodejs24.x", handler: "index.handler", role: role.arn, environment: { API_KEY: key } })

return { apiKey: key }
