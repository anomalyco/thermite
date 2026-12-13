// A MySQL migration that can fail half applied, and a long backfill that resumes per batch.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const db = aws.rds.Cluster("mysql", { engine: "mysql", masterUsername: "app", manageMasterUserPassword: true }, { retain: true })
const env = { DATABASE_URL: `mysql://app:${db.masterPassword}@${db.endpoint}:3306/shop` }

// No retry option: a migration is never retried blindly.
const migrate = aws.command.Command("migrate", {
  run: ["bunx", "prisma", "migrate", "deploy"],
  cwd: "./svc",
  env,
  triggers: [thermite.asset("./svc/migrations").hash],
})

// The batch list is a read, so it is known at plan and each batch is its own keyed command. A crash loses at most
// the batch that was running.
const batches = aws.sql.findBatches({ database: "shop", table: "orders" })
let previous = migrate
for (const batch of batches) {
  previous = aws.command.Command(
    `backfill-orders-${batch.id}`,
    { run: ["bun", "run", "backfill.ts", "--batch", batch.id], env, triggers: [batch.id] },
    { dependsOn: [previous] },
  )
}

return { batches: batches.length }
