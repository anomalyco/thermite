// Next.js on AWS in the OpenNext shape: a server function, buildId-keyed assets, an ISR cache, a CDN.
const account = "111111111111"
const aws = thermite.plugin("./plugins/fake", { account, region: "us-west-2" })
const use1 = thermite.plugin("./plugins/fake", { account, region: "us-east-1" }) // CloudFront reads certificates here

const web = thermite.component("web", () => {
  const build = aws.build.Build("next", {
    cwd: "./web",
    command: ["npx", "open-next", "build"],
    inputs: [thermite.asset("./web").hash],
    env: { NEXT_PUBLIC_API: "https://api.anoma.ly" },
    output: ".open-next",
  })
  const assets = aws.s3.Bucket("static", {})
  const sync = aws.s3.Sync("assets", { bucket: assets.name, source: build.output, prefix: "_next", retainDeploys: 2 })
  const html = aws.s3.Bucket("html", {})
  const cache = aws.dynamodb.Table("cache", { hashKey: "path", billingMode: "PAY_PER_REQUEST", ttl: "expires" })
  const queue = aws.sqs.Queue("revalidate", { fifo: true })

  const role = aws.iam.Role("server", { service: "lambda.amazonaws.com" })
  const server = aws.lambda.Function(
    "server",
    {
      code: build.output,
      runtime: "nodejs24.x",
      handler: "index.handler",
      role: role.arn,
      environment: {
        CACHE_BUCKET: html.name,
        CACHE_TABLE: cache.name,
        REVALIDATE_QUEUE: queue.url,
        NEXT_BUILD_ID: build.hash,
        DATABASE_URL: aws.secrets.getSecret({ id: "web/db" }).fields["url"],
      },
    },
    { dependsOn: [sync] }, // the new function must not serve before its assets exist
  )
  const alias = aws.lambda.Alias("live", { functionName: server.name, aliasName: "live", version: server.version })
  aws.lambda.EventSourceMapping("regen", { eventSourceArn: queue.arn, functionName: server.name })

  const cert = use1.acm.Certificate("web", { domainName: "app.anoma.ly", validationMethod: "DNS" })
  const cdn = aws.cloudfront.Distribution("cdn", {
    aliases: ["app.anoma.ly"],
    certificateArn: cert.arn,
    origins: [{ id: "server", url: alias.origin }, { id: "assets", url: sync.serviceUrl }],
    behaviors: { "/_next/static/*": { origin: "assets", immutable: true }, "/*": { origin: "server" } },
  })
  aws.command.Command(
    "purge",
    { run: ["aws", "cloudfront", "create-invalidation", "--paths", "/*"], env: { DISTRIBUTION: cdn.id, BUILD_ID: build.hash }, triggers: [build.hash] },
    { dependsOn: [alias, cdn], retry: { attempts: 5 } },
  )
  return { host: cdn.domainName }
})

return { host: web.host }
