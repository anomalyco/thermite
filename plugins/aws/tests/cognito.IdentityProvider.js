// A case: a user pool whose users may sign in with Google.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const pool = aws.cognito.UserPool("federated", { tags })
aws.cognito.IdentityProvider("google", {
  userPoolId: pool.id,
  providerName: "Google",
  providerType: "Google",
  providerDetails: { client_id: "thermite-test.apps.googleusercontent.com", client_secret: "not-a-secret", authorize_scopes: "email" },
  attributeMapping: { email: "email" },
})

return {}
