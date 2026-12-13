// Expand/contract: split accounts.full_name in one release, drop the old column in a later one.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const db = aws.rds.Cluster("pg", { engine: "aurora-postgresql", masterUsername: "app", manageMasterUserPassword: true })
const env = { PGHOST: db.endpoint, PGPASSWORD: db.masterPassword, STAGE: thermite.stage }

const expand = aws.command.Command("expand-names", {
  run: ["psql", "-f", "sql/expand.sql"],
  env,
  triggers: [thermite.asset("./sql/expand.sql").hash],
})
// The backfill runs again whenever the expand ran again: its trigger is an output of the expand.
const backfill = aws.command.Command(
  "backfill-names",
  { run: ["bun", "run", "backfill.ts"], env, triggers: [expand.ranAt] },
  { retry: { attempts: 5 } }, // it reports NotReady while rows are left; retries are a resource option (D5)
)
const role = aws.iam.Role("handler", { service: "lambda.amazonaws.com" })
aws.lambda.Function(
  "handler",
  { code: thermite.asset("./src"), runtime: "nodejs24.x", handler: "index.handler", role: role.arn, environment: { PGHOST: db.endpoint } },
  { dependsOn: [backfill] },
)

// The contract step, in a release of its own. Its plan is one create that shows the exact command.
aws.command.Command(
  "drop-full-name",
  { run: ["psql", "-f", "sql/drop.sql"], env, triggers: [thermite.asset("./sql/drop.sql").hash] },
  { dependsOn: [backfill] },
)

return { host: db.endpoint }
