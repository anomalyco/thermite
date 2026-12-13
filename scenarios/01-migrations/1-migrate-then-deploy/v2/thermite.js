// Run pending ORM migrations before the new app version serves traffic.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const db = thermite.component("db", () => {
  const cluster = aws.rds.Cluster(
    "pg",
    { engine: "aurora-postgresql", engineVersion: "16.3", masterUsername: "app", manageMasterUserPassword: true },
    { retain: true },
  )
  // A string built around a secret output is a derived handle: the program never holds the password.
  return { conn: `postgres://app:${cluster.masterPassword}@${cluster.endpoint}:5432/app` }
})

const api = thermite.component("api", () => {
  // An effect is a keyed resource: it runs when it is created and when its props change, never on a no-op deploy.
  const migrate = aws.command.Command("migrate", {
    run: ["bunx", "prisma", "migrate", "deploy"],
    cwd: "./svc",
    env: { DATABASE_URL: db.conn },
    triggers: [thermite.asset("./svc/prisma/migrations").hash],
  })
  const role = aws.iam.Role("handler", { service: "lambda.amazonaws.com" })
  const handler = aws.lambda.Function(
    "handler",
    {
      code: thermite.asset("./svc/src"),
      runtime: "nodejs24.x",
      handler: "index.handler",
      role: role.arn,
      environment: { DATABASE_URL: db.conn },
    },
    { dependsOn: [migrate] }, // ordering that no value expresses: the new code waits for the schema
  )
  const url = aws.lambda.FunctionUrl("url", { functionName: handler.name })
  return { url: url.url }
})

// An unrelated resource: a failed migration blocks the handler, not this.
aws.sqs.Queue("emails", { visibilityTimeout: 60 })

return { apiUrl: api.url }
