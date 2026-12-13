// The checkout service: its own stack, its own migrations, one shared database owned by the core stack.
const aws = thermite.plugin("../plugins/fake", { account: "111111111111", region: "us-east-1" })
const core = thermite.outputs("../core", { stage: thermite.stage })

const env = { DATABASE_URL: `postgres://app:${core.dbPassword}@${core.dbHost}:5432/${core.dbName}` }
const migrate = aws.command.Command("migrate", {
  run: ["bunx", "drizzle-kit", "migrate"],
  env,
  triggers: [thermite.asset("./migrations").hash],
})
const role = aws.iam.Role("service", { service: "lambda.amazonaws.com" })
const fn = aws.lambda.Function(
  "service",
  { code: thermite.asset("./src"), runtime: "nodejs24.x", handler: "index.handler", role: role.arn, environment: env },
  { dependsOn: [migrate] },
)
return { service: fn.name }
