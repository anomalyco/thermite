// The hub account owns the organization's event bus. Its orders rule targets a function in a team's account.
const aws = thermite.plugin("../plugins/fake", { account: "999999999999", region: "us-east-1" })
const members = thermite.outputs("../members", { stage: thermite.stage })

const bus = aws.events.Bus("core", { busName: "core" })
aws.events.BusPolicy("allow-partners", { bus: bus.name, policy: { allow: ["orders", "billing"], action: "events:PutEvents", resource: bus.arn } })
const rule = aws.events.Rule("orders-to-members", { bus: bus.name, ruleName: "orders-to-members-v2", pattern: { source: ["orders"] } })
// The team's function is named by convention, so the hub doesn't have to read the team's stack.
aws.events.Target("orders", { rule: rule.name, targetArn: "arn:fake:lambda:us-east-1:222222222222:function/orders-consumer" })

return { ruleArn: rule.arn, accountId: "999999999999" }
