// A case: a Service Catalog portfolio and a tag option.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

aws.servicecatalog.Portfolio("tools", { providerName: "thermite", description: "the tools", tags: { "thermite:test": "true" } })
aws.servicecatalog.TagOption("team", { key: "team", value: "thermite-test" })

return {}
