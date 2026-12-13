// A case: a resource share of nothing yet, for no one outside the organization, free.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
aws.ram.ResourceShare("shared", { allowExternalPrincipals: false, tags })

return {}
