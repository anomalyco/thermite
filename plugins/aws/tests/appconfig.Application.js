// A case: an AppConfig application, an environment and a profile of feature flags it hosts.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const app = aws.appconfig.Application("flags", { description: "feature flags", tags })
aws.appconfig.Environment("flags", { applicationId: app.id, description: "where the flags are", tags })
aws.appconfig.ConfigurationProfile("flags", { applicationId: app.id, locationUri: "hosted", type: "AWS.AppConfig.FeatureFlags", description: "the flags", tags })

return {}
