// A case: the template ECR makes the repositories of a pull through cache from.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
aws.ecr.RepositoryCreationTemplate("cached", { prefix: "thermite-test-cached", appliedFors: ["PULL_THROUGH_CACHE"], description: "pulled through", imageTagMutability: "IMMUTABLE", resourceTags: tags })

return {}
