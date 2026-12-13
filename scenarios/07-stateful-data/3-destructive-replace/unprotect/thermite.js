// A bucket can't be renamed. The move is staged: a new bucket, a copy, the CDN flipped, the old bucket last.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })
const old = aws.s3.Bucket("assets", { bucketName: "assets-2025" }, { protect: false })

const next = aws.s3.Bucket("assets-v2", { bucketName: "assets-2026", versioning: true })
const copy = aws.s3.Sync("assets-copy", { from: old.name, bucket: next.name, source: "live-to-live", prefix: "" })

aws.cloudfront.Distribution("web", { aliases: ["assets.anoma.ly"], origin: { bucket: next.name } }, { dependsOn: [copy] })
aws.command.Command("invalidate", { run: ["aws", "cloudfront", "create-invalidation", "--paths", "/*"], triggers: [next.name] })

return { bucket: next.name }
