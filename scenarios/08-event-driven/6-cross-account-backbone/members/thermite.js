// A team's account: the consumer, and the permission that lets the hub's rule invoke it.
const aws = thermite.plugin("../plugins/fake", { account: "222222222222", region: "us-east-1" })
const hub = thermite.outputs("../hub", { stage: thermite.stage })

const role = aws.iam.Role("consumer", { service: "lambda.amazonaws.com" })
const consumer = aws.lambda.Function("orders-consumer", { code: thermite.asset("./consumer"), runtime: "nodejs24.x", handler: "index.handler", role: role.arn })
aws.lambda.Permission("from-hub-rule", { functionName: consumer.name, principal: "events.amazonaws.com", sourceArn: hub.ruleArn, sourceAccount: hub.accountId })

return { consumer: consumer.arn }
