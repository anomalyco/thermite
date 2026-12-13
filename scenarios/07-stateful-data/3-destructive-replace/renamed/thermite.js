// A bucket can't be renamed. The move is staged: a new bucket, a copy, the CDN flipped, the old bucket last.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

// The new bucket, refactored into a component. renamedFrom says it is the same bucket under a new key.
const next = thermite.component("cdn", () =>
  aws.s3.Bucket("assets-v2", { bucketName: "assets-2026", versioning: true }, { renamedFrom: "fake.s3.Bucket:assets-v2" }),
)

aws.cloudfront.Distribution("web", { aliases: ["assets.anoma.ly"], origin: { bucket: next.name } })
aws.command.Command("invalidate", { run: ["aws", "cloudfront", "create-invalidation", "--paths", "/*"], triggers: [next.name] })

return { bucket: next.name }
