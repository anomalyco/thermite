// A static site: hashed assets, a mutable index.html, a purge that fires once per content change.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const domain = "www.anoma.ly"

const build = aws.build.Build("site", {
  cwd: "./site",
  command: ["npm", "run", "build"],
  inputs: [thermite.asset("./site").hash],
  env: { PUBLIC_API_URL: "https://api.anoma.ly", SENTRY_DSN: "https://public@sentry.fake.test/1" },
  output: "dist",
})
const bucket = aws.s3.Bucket("assets", {})
// One resource for the whole upload: the plugin writes the pointer files last and keeps the last two deploys.
const sync = aws.s3.Sync("files", { bucket: bucket.name, source: build.output, prefix: "app", retainDeploys: 2 })
const cdn = aws.cloudfront.Distribution("cdn", {
  aliases: [domain],
  origin: { url: sync.serviceUrl },
  behaviors: { "/_astro/*": { ttl: 31536000, immutable: true } },
})
aws.command.Command(
  "purge",
  { run: ["aws", "cloudfront", "create-invalidation", "--paths", "/index.html", "/"], env: { DISTRIBUTION: cdn.id }, triggers: [build.hash] },
  { dependsOn: [sync], retry: { attempts: 5 } },
)

return { host: cdn.domainName, build: build.hash }
