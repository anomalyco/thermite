// One preview per pull request: the stage is "pr-<number>". It deploys into infrastructure the core stack owns.
const aws = thermite.plugin("../plugins/fake", { account: "111111111111", region: "us-east-1" })
const cloudflare = thermite.plugin("../plugins/fake", { account: "cf-anomaly", region: "global" })
const neon = thermite.plugin("../plugins/fake", { account: "neon-anomaly", region: "aws-us-east-1" })

const core = thermite.outputs("../core", { stage: "prod" })
const pr = thermite.stage
const host = `${pr}.preview.example.com`

const api = thermite.component("api", () => {
  const table = aws.dynamodb.Table("data", { hashKey: "id", billingMode: "PAY_PER_REQUEST" })
  const role = aws.iam.Role("fn", { service: "lambda.amazonaws.com" })
  const fn = aws.lambda.Function("fn", { code: thermite.asset("./api"), runtime: "nodejs24.x", handler: "index.handler", role: role.arn, environment: { TABLE: table.name } })
  return { url: aws.lambda.FunctionUrl("url", { functionName: fn.name }).url }
})

const web = thermite.component("web", () => {
  const build = aws.build.Build("site", { cwd: "./web", command: ["next", "build"], inputs: [thermite.asset("./web").hash], env: { NEXT_PUBLIC_API: `https://api-${host}` }, output: "out" })
  const sync = aws.s3.Sync("files", { bucket: core.previewBucketName, source: build.output, prefix: pr, retainDeploys: 1 })
  aws.cloudfront.Origin("origin", { distributionId: core.previewCdnId, originPath: sync.originPath, hostHeader: host })
  cloudflare.dns.Record("cname", { zoneId: core.hostedZoneId, type: "CNAME", name: `${pr}.preview`, content: core.previewCdnHost })
  return { url: `https://${host}` }
})

const branch = neon.neon.Branch("db", { projectId: "shop", parentId: "main", branchName: pr }, { retry: { attempts: 4 } })

return { api: api.url, web: web.url, db: branch.id }
