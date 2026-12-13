// A case: a group of a user pool and a user in it, all free until the user signs in.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const pool = aws.cognito.UserPool("grouped", { tags })
const group = aws.cognito.UserGroup("readers", { userPoolId: pool.id, name: "thermite-test-readers", description: "made by the thermite tests", precedence: 1 })
const user = aws.cognito.User("grace", { userPoolId: pool.id, username: "thermite-test-grace", messageAction: "SUPPRESS" })
aws.cognito.UserInGroup("grace", { userPoolId: pool.id, groupName: "thermite-test-readers", username: "thermite-test-grace" }, { dependsOn: [group, user] })

return {}
