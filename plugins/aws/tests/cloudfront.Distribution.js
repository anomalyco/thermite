// A case: a CloudFront distribution whose flattened Pulumi props include wrapper lists (aliases, origins,
// custom headers, allowed/cached methods, geo restriction).

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const access = aws.cloudfront.OriginAccessControl("site", {
  name: "thermite-site-access",
  description: "made by the thermite tests",
  originAccessControlOriginType: "s3",
  signingBehavior: "always",
  signingProtocol: "sigv4",
})

aws.cloudfront.Distribution("site", {
  comment: "made by the thermite tests",
  enabled: true,
  aliases: ["cdn.example.test"],
  origins: [{
    originId: "site-origin",
    domainName: "site-origin.s3.us-east-1.amazonaws.com",
    originAccessControlId: access.id,
    customHeaders: [{ name: "X-Thermite-Test", value: "yes" }],
    s3OriginConfig: { originAccessIdentity: "" },
  }],
  defaultCacheBehavior: {
    targetOriginId: "site-origin",
    viewerProtocolPolicy: "redirect-to-https",
    allowedMethods: ["GET", "HEAD"],
    cachedMethods: ["GET", "HEAD"],
    cachePolicyId: "658327ea-f89d-4fab-a63d-7e88639e58f6",
    compress: true,
  },
  restrictions: { geoRestriction: { restrictionType: "none", locations: [] } },
  viewerCertificate: { cloudfrontDefaultCertificate: true },
  priceClass: "PriceClass_100",
})

return {}
