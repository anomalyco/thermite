// A case: a grant of a key to the account, the grant free and the key free while it waits seven days to be deleted.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const key = aws.kms.Key("granted", { description: "made by the thermite tests", deletionWindowInDays: 7, tags })
aws.kms.Grant("decrypt", { keyId: key.keyId, granteePrincipal: "arn:aws:iam::123456789012:root", operations: ["Decrypt"] })

return {}
