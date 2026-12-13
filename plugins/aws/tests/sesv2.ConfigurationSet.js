// A case: an SES configuration set that sends over TLS only, and keeps no reputation metrics.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
aws.sesv2.ConfigurationSet("mail", { configurationSetName: "thermite-test-mail", deliveryOptions: { tlsPolicy: "REQUIRE" }, reputationOptions: { reputationMetricsEnabled: false }, tags })

return {}
