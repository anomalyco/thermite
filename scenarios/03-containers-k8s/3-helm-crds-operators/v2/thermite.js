// cert-manager from a Helm chart, an issuer and a certificate from its CRDs, and an ingress whose load balancer
// hostname goes into a DNS record.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })
const cloudflare = thermite.plugin("./plugins/fake", {
  account: "cf-anomaly",
  region: "global",
  token: aws.secrets.getSecret({ id: "cloudflare/api" }).fields["token"],
})
const k8s = thermite.plugin("./plugins/fake", {
  account: "111111111111",
  region: "us-east-1",
  cluster: "https://platform.eks.us-east-1.fake.test",
  token: aws.eks.getToken({ cluster: "platform" }).token,
})

// One resource for the whole chart: the plan shows the chart and its version, not the objects it renders.
const certManager = k8s.helm.Release("cert-manager", {
  chart: "jetstack/cert-manager",
  version: "1.17.0",
  namespace: "cert-manager",
  installCrds: true,
  values: { replicaCount: 2 },
})
const issuer = k8s.certmanager.ClusterIssuer(
  "le-prod",
  { acme: { server: "https://acme-v02.api.letsencrypt.org/directory", solver: "dns01-cloudflare" }, solverToken: aws.secrets.getSecret({ id: "cloudflare/api" }).fields["token"] },
  { dependsOn: [certManager] },
)
const certificate = k8s.certmanager.Certificate("api-tls", { issuer: issuer.name, dnsNames: ["api.anoma.ly"], namespace: "apps" })
const ingress = k8s.k8s.Ingress("api", { namespace: "apps", host: "api.anoma.ly", tlsSecretName: certificate.secretName, className: "nginx" })

// The controller fills the load balancer in after the ingress exists. The type declares the shape of the list, so
// a literal index into it is a data position, not a cut.
const zone = cloudflare.dns.getZone({ name: "anoma.ly" })
cloudflare.dns.Record("api", { zoneId: zone.id, type: "CNAME", name: "api", content: ingress.hostnames[0].hostname, proxied: false })

return { host: "api.anoma.ly" }
