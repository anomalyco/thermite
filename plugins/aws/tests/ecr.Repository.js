// A case: a repository thermite names, that deletes its images with it.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const repository = aws.ecr.Repository("images", { imageTagMutability: "MUTABLE", imageScanningConfiguration: { scanOnPush: false }, forceDelete: true, tags: { "thermite:test": "true" } })

aws.ecr.PullThroughCacheRule("public", { ecrRepositoryPrefix: "thermite-test-public", upstreamRegistryUrl: "public.ecr.aws" })

return { url: repository.repositoryUrl }
