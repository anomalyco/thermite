// One stack, three regions: the certificate has to be in us-east-1, the origin is in eu-west-1.
const account = "111111111111"
const use1 = thermite.plugin("../plugins/fake", { account, region: "us-east-1" })
const euw1 = thermite.plugin("../plugins/fake", { account, region: "eu-west-1" })
const global = thermite.plugin("../plugins/fake", { account, region: "global" })

const cert = use1.acm.Certificate("cert", { domainName: "shop.example", validationMethod: "DNS" })
const origin = euw1.s3.Bucket("origin", {})
const cdn = global.cloudfront.Distribution("web", { aliases: ["shop.example"], certificateArn: cert.arn, origin: { bucket: origin.regionalDomainName } })

return { host: cdn.domainName }
