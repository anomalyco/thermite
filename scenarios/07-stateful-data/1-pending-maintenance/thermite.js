// Pin the database's engine version and bump it on purpose.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const db = aws.rds.Cluster(
  "main",
  {
    engine: "postgres",
    engineVersion: "16.2",
    instanceClass: "db.r7g.xlarge",
    applyImmediately: false, // the change waits for the maintenance window
    autoMinorVersionUpgrade: true,
    backupRetentionDays: 21,
    masterUsername: "app",
    manageMasterUserPassword: true,
  },
  { protect: true },
)
aws.http.Request(
  "health-main",
  { method: "GET", url: `https://${db.endpoint}/status`, expect: { status: "available" }, triggers: [db.liveEngineVersion] },
  { retry: { attempts: 30 } },
)

return { declared: "16.2", live: db.liveEngineVersion }
