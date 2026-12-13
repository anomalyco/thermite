// A wildcard certificate through DNS-01: a CAA record first, a propagation wait, then validation.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })
const cloudflare = thermite.plugin("./plugins/fake", { account: "cf-anomaly", region: "global" })

const zone = cloudflare.dns.getZone({ name: "anoma.ly" })
const caa = cloudflare.dns.Record("caa", { zoneId: zone.id, type: "CAA", name: "anoma.ly", content: "0 issue \"amazon.com\"", proxied: false })

const cert = aws.acm.Certificate("wild", { domainName: "*.anoma.ly", validationMethod: "DNS" }, { dependsOn: [caa] })

// A lookup in a pending map by a key the program knows: a data position, so nothing is cut.
const option = cert.validationOptions["*.anoma.ly"]
const record = cloudflare.dns.Record("auth-wild", { zoneId: zone.id, type: option.type, name: option.name, content: option.value, ttl: 60, proxied: false })

// The wait for propagation is an effect with the retry option: it asks a resolver until the record answers.
const propagated = aws.http.Request(
  "wait-dns01",
  { method: "GET", url: `https://dns.google/resolve?name=${option.name}&type=CNAME`, expect: { answer: true }, triggers: [record.id] },
  { retry: { attempts: 30 } },
)
const validated = aws.acm.CertificateValidation("sig", { certificateArn: cert.arn, recordIds: [record.id] }, { dependsOn: [propagated] })

return { certificate: validated.certificateArn }
