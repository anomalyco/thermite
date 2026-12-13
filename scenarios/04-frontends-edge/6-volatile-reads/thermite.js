// Reads of volatile values decide structure at plan. The plan pins what they returned.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })
const github = thermite.plugin("./plugins/fake", { account: "gh-anomalyco", region: "global" })

// A read: it runs for real during plan. Its result is plain data, so branching on it is not a cut.
const pr = github.github.getPullRequest({ repo: "anomalyco/shop", number: 482 })

const bucket = aws.s3.Bucket("preview", {})
if (pr.mergeable === "clean") {
  // Only a mergeable PR gets its preview promoted.
  aws.dns.Record("promoted", { zoneId: "zone-preview", type: "CNAME", name: "pr-482", content: bucket.regionalDomainName })
}

return { mergeable: pr.mergeable }
