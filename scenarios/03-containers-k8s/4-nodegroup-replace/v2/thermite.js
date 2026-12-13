// A managed nodegroup that follows the optimized AMI. A new AMI replaces the group.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

// A read: the plan knows the release version and pins it, so an AMI bump is visible in a plan.
const release = aws.ssm.getParameter({ name: "/eks/optimized-ami/1.32/arm64/release_version" })

const nodes = aws.eks.Nodegroup(
  "main",
  { cluster: "platform", releaseVersion: release.value, instanceTypes: ["t4g.large"] },
  { protect: true },
)

return { nodegroup: nodes.name, release: release.value }
