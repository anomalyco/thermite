// The shared production infrastructure every preview deploys into.
const aws = thermite.plugin("../plugins/fake", { account: "111111111111", region: "us-east-1" })
const cloudflare = thermite.plugin("../plugins/fake", { account: "cf-anomaly", region: "global" })

const zone = cloudflare.dns.getZone({ name: "example.com" })
const cert = aws.acm.Certificate("preview", { domainName: "*.preview.example.com", validationMethod: "DNS" })
const bucket = aws.s3.Bucket("previews", {})
const cdn = aws.cloudfront.Distribution("previews", { aliases: ["*.preview.example.com"], certificateArn: cert.arn, origin: { bucket: bucket.regionalDomainName } })

return {
  previewCertArn: cert.arn,
  previewBucketName: bucket.name,
  previewCdnId: cdn.id,
  previewCdnHost: cdn.domainName,
  hostedZoneId: zone.id,
  unrelated: "previews never read this",
}
