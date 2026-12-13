// An EKS cluster and what runs in it, in one program: the Kubernetes instance is configured from the cluster.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const clusterRole = aws.iam.Role("cluster", { service: "eks.amazonaws.com" })
const cluster = aws.eks.Cluster("main", {
  version: "1.32",
  roleArn: clusterRole.arn,
  subnetIds: ["subnet-0a1b2c3d", "subnet-4e5f6a7b"],
})
aws.iam.OidcProvider("main", { issuer: cluster.oidcIssuer, audiences: ["sts.amazonaws.com"] })
aws.eks.Nodegroup("main", { cluster: cluster.name, releaseVersion: "1.32.1-20261201", instanceTypes: ["t4g.large"] })

// Config that depends on a created resource: this instance is pending until the cluster exists. Everything
// declared under it is still planned now, and lands in a later round of the same apply.
const k8s = thermite.plugin("./plugins/fake", {
  account: "111111111111",
  region: "us-east-1",
  cluster: cluster.endpoint,
  token: aws.eks.getToken({ cluster: cluster.name }).token, // a short-lived handle; only config may hold it
})

const namespace = k8s.k8s.Namespace("apps", { namespaceName: "apps" })
const irsa = aws.iam.Role("api-irsa", { assumeRolePolicy: { federated: cluster.oidcIssuer } })
const account = k8s.k8s.ServiceAccount("api-sa", {
  namespace: namespace.name,
  annotations: { "eks.amazonaws.com/role-arn": irsa.arn },
})
k8s.k8s.Deployment("api", {
  namespace: namespace.name,
  replicas: 2,
  image: "111111111111.dkr.ecr.us-east-1.fake.test/shop/api:2026-12-06",
  serviceAccount: account.name,
})

// A read under a pending instance can't run yet, so its result is pending, and branching on it is a cut.
const version = k8s.k8s.getServerVersion({})
if (version.minor >= 30) {
  k8s.k8s.PodSecurity("baseline", { namespace: namespace.name, level: "baseline" })
}

return { cluster: cluster.name }
