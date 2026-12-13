// A CloudFront distribution on anoma.ly, with a certificate validated through DNS records in Cloudflare.
const account = "111111111111"
const aws = thermite.plugin("./plugins/fake", { account, region: "us-east-2" })
const use1 = thermite.plugin("./plugins/fake", { account, region: "us-east-1" }) // CloudFront reads certificates here
const cloudflare = thermite.plugin("./plugins/fake", {
  account: "cf-anomaly",
  region: "global",
  token: aws.secrets.getSecret({ id: "shared/cloudflare" }).fields["apiToken"],
})

const domain = "anoma.ly"
const zone = cloudflare.dns.getZone({ name: domain }) // a read: known at plan

const bucket = aws.s3.Bucket("site", {}) // declared before the cut, so it is in the first plan

const cert = use1.acm.Certificate("site", {
  domainName: domain,
  subjectAlternativeNames: [`*.${domain}`, `api.${domain}`],
  validationMethod: "DNS",
})

// A pending list on the first deploy: mapping over it is a plain cut. The records are keyed by index, never by
// the pending value.
const records = cert.validationRecords.map((record, index) =>
  cloudflare.dns.Record(`site-cert-${index}`, { zoneId: zone.id, type: record.type, name: record.name, content: record.value, proxied: false, ttl: 60 }),
)
const validated = use1.acm.CertificateValidation(
  "site",
  { certificateArn: cert.arn, recordIds: records.map((record) => record.id) },
  { dependsOn: records, retry: { attempts: 20 } },
)
const cdn = aws.cloudfront.Distribution("web", {
  aliases: [domain, `www.${domain}`],
  certificateArn: validated.certificateArn,
  origin: { domainName: bucket.regionalDomainName },
})
cloudflare.dns.Record("site", { zoneId: zone.id, type: "CNAME", name: domain, content: cdn.domainName, proxied: false })

return { url: `https://${domain}`, certificate: cert.arn }
