// A Step Functions state machine whose definition is JSON built in code around ARNs that don't exist yet.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const role = aws.iam.Role("exec", { service: "states.amazonaws.com" })
const names = ["place-order", "charge", "refund"]
const functions = names.map((name) =>
  aws.lambda.Function(name, { code: thermite.asset("./fns"), runtime: "nodejs24.x", handler: `${name}.handler`, role: role.arn }),
)
const [place, charge, refund] = functions
const logs = aws.logs.Group("sfn-logs", { retentionDays: 14 })

aws.iam.RolePolicy("exec-allow", {
  role: role.name,
  policy: { Statement: [{ Effect: "Allow", Action: "lambda:InvokeFunction", Resource: functions.map((fn) => fn.arn) }] },
})

// The whole definition is one string. Its pending parts stay parts: the plan shows which ARNs are folded in.
const definition = JSON.stringify({
  StartAt: "Place",
  States: {
    Place: { Type: "Task", Resource: place.arn, Next: "Charge" },
    Charge: { Type: "Task", Resource: charge.arn, Catch: [{ ErrorEquals: ["States.ALL"], Next: "Refund" }], End: true },
    Refund: { Type: "Task", Resource: refund.arn, End: true },
  },
})
const machine = aws.stepfunctions.StateMachine(
  "orders",
  { definition, roleArn: role.arn, loggingArn: logs.arn },
  { retry: { attempts: 5 } }, // a new role isn't assumable right away
)

// IDs come from the list of names, never from a resource's output.
names.forEach((name, index) => {
  aws.lambda.Permission(`invoke-${name}`, { functionName: functions[index].name, principal: "states.amazonaws.com", sourceArn: machine.arn })
})

const orders = aws.dynamodb.Table("orders", { hashKey: "id", billingMode: "PAY_PER_REQUEST", streamEnabled: thermite.stage === "prod" })
if (orders.streamArn) {
  aws.lambda.EventSourceMapping("place-stream", { functionName: place.name, eventSourceArn: orders.streamArn })
}

aws.http.Request(
  "smoke",
  { method: "POST", url: "https://states.us-east-1.fake.test/executions", body: { stateMachineArn: machine.arn }, expect: { status: "SUCCEEDED" }, triggers: [machine.arn] },
  { retry: { attempts: 12 } },
)

return { machine: machine.arn }
