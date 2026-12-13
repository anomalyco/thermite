const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const app = aws.appconfig.Application("flags", { description: "feature flags, changed", tags })
aws.appconfig.Environment("flags", { applicationId: app.id, description: "where the flags are, changed", tags })
aws.appconfig.ConfigurationProfile("flags", { applicationId: app.id, locationUri: "hosted", type: "AWS.AppConfig.FeatureFlags", description: "the flags, changed", tags })

return {}
