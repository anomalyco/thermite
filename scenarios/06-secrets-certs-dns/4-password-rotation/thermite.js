// Database credentials: the master password is the platform's, the app password comes from a secret store.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const key = aws.kms.Key("db", { enableKeyRotation: true })
const db = aws.rds.Cluster("main", { engine: "aurora-postgresql", masterUsername: "admin", manageMasterUserPassword: true, kmsKeyId: key.arn })

// The app's password lives in the store, and a rotation happens there. The read returns a handle and the plan
// pins its version; the fingerprint is part of change detection, so a rotation shows as updates.
const password = aws.secrets.getSecret({ id: "db/app" }).fields["password"]

const stored = aws.secretsmanager.Secret("db-app-user", { secretName: "db-app-user", value: password })
const grant = aws.command.Command("create-user", {
  run: ["psql", "-f", "sql/app-user.sql"],
  env: { PGHOST: db.endpoint, PGPASSWORD: db.masterPassword, APP_PASSWORD: password },
})
const verified = aws.http.Request(
  "verify-app",
  { method: "GET", url: "https://app.anoma.ly/healthz", expect: { dbConnected: true }, triggers: [grant.ranAt] },
  { retry: { attempts: 10 } },
)
const role = aws.iam.Role("app", { service: "lambda.amazonaws.com" })
aws.lambda.Function(
  "app",
  { code: thermite.asset("./app"), runtime: "nodejs24.x", handler: "index.handler", role: role.arn, environment: { SECRET_ARN: stored.arn } },
  { dependsOn: [verified] },
)

return { masterSecret: db.masterSecretArn }
