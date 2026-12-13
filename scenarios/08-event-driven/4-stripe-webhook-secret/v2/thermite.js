// A Stripe webhook: registered once the route is live, with its signing secret handed to the handler.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })
const stripe = thermite.plugin("./plugins/fake", {
  account: "stripe-anomaly",
  region: "live",
  token: aws.secrets.getSecret({ id: "stripe/api" }).fields["secretKey"],
})

const domain = "hooks.anoma.dev"

const api = aws.apigateway.Api("hooks", { domain })
const role = aws.iam.Role("handler", { service: "lambda.amazonaws.com" })
const handler = aws.lambda.Function("stripe-handler", { code: thermite.asset("./handler"), runtime: "nodejs24.x", handler: "index.handler", role: role.arn })
const route = aws.apigateway.Route("stripe", { api: api.id, path: "/stripe", integration: handler.arn })

// dependsOn: Stripe starts delivering the moment the endpoint exists, so the route has to be live first.
const endpoint = stripe.stripe.WebhookEndpoint(
  "billing",
  { url: `https://${domain}/stripe`, events: ["payment_intent.succeeded", "payment_intent.payment_failed"] },
  { dependsOn: [route] },
)

// The signing secret is returned once, at creation. It is a secret output: a handle here, and the handler gets
// it through a resource that sets its environment after the endpoint exists.
aws.lambda.FunctionEnvironment("stripe-handler-env", { functionName: handler.name, variables: { STRIPE_SIGNING_SECRET: endpoint.secret } })

return { endpoint: endpoint.id, signingSecret: endpoint.secret }
