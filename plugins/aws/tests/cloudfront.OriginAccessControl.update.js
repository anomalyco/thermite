const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

aws.cloudfront.OriginAccessControl("assets", { description: "made again by the thermite tests", originAccessControlOriginType: "s3", signingBehavior: "always", signingProtocol: "sigv4" })
aws.cloudfront.CachePolicy("assets", {
  comment: "made again by the thermite tests",
  defaultTtl: 7200,
  maxTtl: 86400,
  minTtl: 1,
  parametersInCacheKeyAndForwardedToOrigin: { enableAcceptEncodingGzip: false, enableAcceptEncodingBrotli: false, cookiesConfig: { cookieBehavior: "none" }, headersConfig: { headerBehavior: "none" }, queryStringsConfig: { queryStringBehavior: "none" } },
})

return {}
