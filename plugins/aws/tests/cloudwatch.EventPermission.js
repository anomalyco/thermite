// A case: an event bus another account may put events on, by a statement of its policy.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const bus = aws.cloudwatch.EventBus("shared", { tags })
aws.cloudwatch.EventPermission("partner", { eventBusName: bus.name, principal: "111122223333", statementId: "thermite-test-partner" })

return {}
