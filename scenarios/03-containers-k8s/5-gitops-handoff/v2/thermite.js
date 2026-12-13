// Bootstrap ArgoCD on a cluster, apply the root Application, then hand the apps over to Git.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })
const k8s = thermite.plugin("./plugins/fake", {
  account: "111111111111",
  region: "us-east-1",
  cluster: "https://platform.eks.us-east-1.fake.test",
  token: aws.eks.getToken({ cluster: "platform" }).token,
})

const argo = k8s.helm.Release("argo-cd", { chart: "argo/argo-cd", version: "7.7.5", namespace: "argocd", installCrds: true })
const root = k8s.argo.Application(
  "root",
  { repoUrl: "https://github.com/anomalyco/platform-apps", path: "apps", namespace: "argocd", selfHeal: true },
  { dependsOn: [argo] },
)

// The api starts out declared here. Once Argo owns apps/**, thermite has to let go of it without deleting it.
k8s.k8s.Deployment("api", { namespace: "apps", replicas: 2, image: "ghcr.io/anomalyco/api:1.4.0" }, { retain: true })

return { application: root.name, sync: root.syncStatus }
