// One stack, two agents.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

aws.rds.Instance("main", { engine: "postgres", engineVersion: "16.2", masterUsername: "app", manageMasterUserPassword: true })
aws.cloudfront.Distribution("cdn", { aliases: ["shop.example"], origin: { domainName: "origin.shop.example" }, behaviors: { "/*": { ttl: 60 } } })

const role = aws.iam.Role("api", { service: "lambda.amazonaws.com" })
aws.lambda.Function("api", { code: thermite.asset("./fn"), runtime: "nodejs24.x", handler: "index.handler", role: role.arn })

return {}
