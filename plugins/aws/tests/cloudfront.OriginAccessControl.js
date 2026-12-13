// A case: an origin access control and a cache policy of CloudFront's.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

aws.cloudfront.OriginAccessControl("assets", { description: "made by the thermite tests", originAccessControlOriginType: "s3", signingBehavior: "always", signingProtocol: "sigv4" })
aws.cloudfront.CachePolicy("assets", {
  comment: "made by the thermite tests",
  defaultTtl: 3600,
  maxTtl: 86400,
  minTtl: 1,
  parametersInCacheKeyAndForwardedToOrigin: { enableAcceptEncodingGzip: false, enableAcceptEncodingBrotli: false, cookiesConfig: { cookieBehavior: "none" }, headersConfig: { headerBehavior: "none" }, queryStringsConfig: { queryStringBehavior: "none" } },
})

return {}
