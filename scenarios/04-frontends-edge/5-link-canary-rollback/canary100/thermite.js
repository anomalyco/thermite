// A frontend built against one backend release, a canary alias, and a rollback that repoints it.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

// All config is constants in code (D12, D20). A promotion or a rollback is an edit of these and a deploy.
const release = "2026.12.1"
const pinnedApiVersion = null // null: serve the version this deploy publishes
const canaryPercent = 100
const domain = "anoma.ly"

const api = thermite.component("api", () => {
  const db = aws.rds.Cluster("main", { engine: "aurora-postgresql", masterUsername: "app", manageMasterUserPassword: true }, { protect: true })
  const migrate = aws.command.Command(
    "migrate",
    { run: ["bunx", "drizzle-kit", "migrate"], env: { PGHOST: db.endpoint, PGPASSWORD: db.masterPassword }, triggers: [thermite.asset("./api/schema").hash] },
    { retry: { attempts: 3 } },
  )
  const role = aws.iam.Role("fn", { service: "lambda.amazonaws.com" })
  const fn = aws.lambda.Function("fn", {
    code: thermite.asset("./api/src"),
    runtime: "nodejs24.x",
    handler: "index.handler",
    role: role.arn,
    environment: { DATABASE_URL: aws.secrets.getSecret({ id: "shop/db-url" }).fields["url"], VERSION: release },
  })
  // Every published version is kept, so a rollback has something to point at.
  const version = aws.lambda.Version("v", { functionName: fn.name, codeHash: fn.codeHash }, { retain: true })
  const live = aws.lambda.Alias(
    "live",
    {
      functionName: fn.name,
      aliasName: "live",
      version: pinnedApiVersion === null ? version.version : pinnedApiVersion,
      routing: { percent: canaryPercent },
    },
    { dependsOn: [migrate] }, // the schema moves before traffic does
  )
  return { endpoint: `https://api.${domain}`, alias: live.arn }
})

const site = thermite.component("site", () => {
  const build = aws.build.Build("web", {
    cwd: "./web",
    command: ["next", "build"],
    inputs: [thermite.asset("./web").hash],
    env: { NEXT_PUBLIC_API: api.endpoint }, // the frontend is built against the backend's endpoint
    output: "out",
  })
  const bucket = aws.s3.Bucket("site", {})
  const sync = aws.s3.Sync("out", { bucket: bucket.name, source: build.output, prefix: "site", retainDeploys: 3 })
  aws.command.Command("purge", { run: ["purge", "/*"], triggers: [build.hash] }, { dependsOn: [sync] })
  return { bucket: bucket.name }
})

return { api: api.endpoint, site: site.bucket }
