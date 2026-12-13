// A Vercel project on an apex domain whose DNS is at Cloudflare: Vercel issues a token, Cloudflare publishes it,
// Vercel verifies, and only then the redirect goes in.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })
const github = thermite.plugin("./plugins/fake", { account: "gh-anomalyco", region: "global" })
const vercel = thermite.plugin("./plugins/fake", { account: "vercel-anomaly", region: "global", token: aws.secrets.getSecret({ id: "vercel/api" }).fields["token"] })
const cloudflare = thermite.plugin("./plugins/fake", { account: "cf-anomaly", region: "global" })

const repo = github.github.Repository("web", { owner: "anomalyco", repoName: "web", private: true })
const project = vercel.vercel.Project("app", { gitRepository: repo.fullName, framework: "nextjs" })
vercel.vercel.EnvironmentVariable("database-url", { projectId: project.id, key: "DATABASE_URL", value: aws.secrets.getSecret({ id: "web/db" }).fields["url"] })

const zone = cloudflare.dns.getZone({ name: "anoma.ly" })
cloudflare.dns.Record("apex", { zoneId: zone.id, type: "CNAME", name: "@", content: project.url, proxied: false })

const domain = vercel.vercel.ProjectDomain("apex", { projectId: project.id, domain: "anoma.ly" })
// The token is the first entry of a list the API returns. The type declares the list's shape, so a literal index
// into it is data, and the record is in the first plan.
const token = domain.verification[0]
const txt = cloudflare.dns.Record("vercel-verify", { zoneId: zone.id, type: "TXT", name: token.name, content: token.value, proxied: false })

const ready = aws.http.Request(
  "dns-ready",
  { method: "GET", url: "https://dns.fake.test/resolve?name=_vercel.anoma.ly&type=TXT", expect: { status: 200 }, triggers: [txt.id] },
  { retry: { attempts: 20 } },
)
// Vercel refuses the redirect until it has verified the domain: a transient error of the type, retried.
vercel.vercel.ProjectRedirect("www", { projectId: project.id, from: "www.anoma.ly", to: "anoma.ly" }, { dependsOn: [ready], retry: { attempts: 5 } })

return { url: "https://anoma.ly" }
