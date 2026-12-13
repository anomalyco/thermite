// One isolated environment per pull request: the stage is the PR, "pr-482".
// The account is left out on purpose: the first deploy of a stage pins the account its credentials reach (D12).
const aws = thermite.plugin("./plugins/fake", { region: "us-east-1" })

const slug = thermite.stage
const zone = aws.dns.getZone({ name: "preview.anoma.ly" }) // a read: it runs during plan and the plan pins it

const app = thermite.component("app", () => {
  const table = aws.dynamodb.Table("hits", {
    hashKey: "id",
    billingMode: "PAY_PER_REQUEST",
    streamEnabled: true,
    tags: { stage: slug },
  })
  const role = aws.iam.Role("api", { service: "lambda.amazonaws.com" })
  const fn = aws.lambda.Function(
    "api",
    {
      code: thermite.asset("./api"),
      runtime: "nodejs24.x",
      handler: "index.handler",
      role: role.arn,
      environment: { TABLE: table.name },
    },
    { retry: { attempts: 3 } },
  )
  const url = aws.lambda.FunctionUrl("url", { functionName: fn.name })
  aws.dns.Record("cname", { zoneId: zone.id, type: "CNAME", name: `${slug}.preview`, values: [url.host] })

  // A created value decides structure: a boolean cut, with a preview of each answer.
  if (table.streamArn) {
    aws.lambda.EventSourceMapping("stream", { eventSourceArn: table.streamArn, functionName: fn.name })
  }
  return { url: url.url }
})

aws.budgets.Budget("cap", { limit: 20, notify: "ops@example.org", tag: slug })

return { url: app.url, previewUrl: `https://${slug}.preview.anoma.ly` }
