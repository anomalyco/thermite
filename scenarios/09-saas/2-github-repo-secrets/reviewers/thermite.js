// A GitHub repository with environments and secrets. Secrets are write-only on GitHub's side.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })
const github = thermite.plugin("./plugins/fake", {
  account: "gh-anomalyco",
  region: "global",
  token: aws.secrets.getSecret({ id: "gh/pat" }).fields["token"],
})

thermite.component("gh", () => {
  const repo = github.github.Repository("shop", { owner: "anomalyco", repoName: "shop-v2", private: true, deleteBranchOnMerge: true, topics: ["shop"] }, { protect: true })

  const staging = github.github.Environment("staging", { repository: repo.name, environmentName: "staging", waitTimer: 60, reviewers: ["thdxr", "jayair"] })
  github.github.Environment("prod", { repository: repo.name, environmentName: "prod", reviewers: ["thdxr", "jayair"], preventSelfReview: true })

  // Handles from the store. GitHub never returns these values, so what the plan compares is the fingerprint.
  github.github.EnvironmentSecret("staging-stripe-key", {
    repository: repo.name,
    environment: staging.name,
    secretName: "STRIPE_SECRET_KEY",
    value: aws.secrets.getSecret({ id: "stripe/test" }).fields["secretKey"],
  })
  github.github.RepositorySecret("ghcr", { repository: repo.name, secretName: "GHCR_PAT", value: aws.secrets.getSecret({ id: "gh/pat" }).fields["token"] })
})

return {}
