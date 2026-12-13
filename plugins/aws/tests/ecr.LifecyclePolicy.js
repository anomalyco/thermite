// A case: a repository with a lifecycle policy and a policy of its own.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const repository = aws.ecr.Repository("kept", { forceDelete: true, tags: { "thermite:test": "true" } })
aws.ecr.LifecyclePolicy("kept", {
  repository: repository.name,
  policy: JSON.stringify({ rules: [{ rulePriority: 1, description: "keep the newest", selection: { tagStatus: "any", countType: "imageCountMoreThan", countNumber: 10 }, action: { type: "expire" } }] }),
})
aws.ecr.RepositoryPolicy("kept", {
  repository: repository.name,
  policy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Sid: "pull10", Effect: "Allow", Principal: { AWS: "arn:aws:iam::123456789012:root" }, Action: ["ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer"] }] }),
})

return { repository: repository.repositoryUrl }
