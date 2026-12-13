// A case: a key's policy of its own, which keeps the account's root its administrator; the policy free and the key
// free while it waits seven days to be deleted.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const key = aws.kms.Key("policed", { description: "made by the thermite tests", deletionWindowInDays: 7, tags })
aws.kms.KeyPolicy("policed", {
  keyId: key.keyId,
  policy: JSON.stringify({ Version: "2012-10-17", Id: "thermite-test", Statement: [{ Sid: "root", Effect: "Allow", Principal: { AWS: "arn:aws:iam::123456789012:root" }, Action: "kms:*", Resource: "*" }] }),
})

return {}
