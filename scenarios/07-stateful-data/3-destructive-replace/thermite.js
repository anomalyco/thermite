// The starting point: one bucket behind the CDN.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const old = aws.s3.Bucket("assets", { bucketName: "assets-2025" }, { protect: true })
aws.cloudfront.Distribution("web", { aliases: ["assets.anoma.ly"], origin: { bucket: old.name } })
aws.command.Command("invalidate", { run: ["aws", "cloudfront", "create-invalidation", "--paths", "/*"], triggers: [old.name] })

return { bucket: old.name }
