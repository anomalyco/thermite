// A case: an OpenID Connect provider, as a CI system's that assumes roles.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const provider = aws.iam.OpenIdConnectProvider("ci", {
  url: "https://thermite-test.example.com",
  clientIdLists: ["sts.amazonaws.com"],
  thumbprintLists: ["1b511abead59c6ce207077c0bf0e0043b1382612"],
  tags: { "thermite:test": "true" },
})

return { arn: provider.arn }
