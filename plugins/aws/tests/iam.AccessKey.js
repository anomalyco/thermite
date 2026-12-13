// A case: a user's access key, and a credential of the user's for Amazon Keyspaces. The user goes with whatever keys
// it has (forceDestroy): a key's create can't be found again after a crash, and plugin test's twice check makes one.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const user = aws.iam.User("keyed", { forceDestroy: true, tags })
aws.iam.AccessKey("key", { user: user.name })
aws.iam.ServiceSpecificCredential("keyspaces", { serviceName: "cassandra.amazonaws.com", userName: user.name })

return {}
