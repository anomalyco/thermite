// A case of "thermite plugin test": a managed policy thermite names, and a new version of its document.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const policy = aws.iam.Policy("policy", {
  description: "made by thermite's tests",
  policy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Action: "s3:ListAllMyBuckets", Resource: "*" }] }),
  tags: { "thermite:test": "true" },
})

return { arn: policy.arn }
