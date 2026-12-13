// A question about text that holds a pending part gives a value computed from it: a cut at the call that gets it.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const bucket = aws.s3.Bucket("data", {})
const db = aws.rds.Instance("main", { engine: "postgres", multiAz: true, masterUsername: "app", manageMasterUserPassword: true })
const cert = aws.acm.Certificate("site", { domainName: "shop.example", subjectAlternativeNames: ["www.shop.example"] })

const url = `https://${db.endpoint}/`
const secure = url.startsWith("https")
aws.ec2.Vpc("main", { cidrBlock: "10.0.0.0/16", tags: { secure: String(secure) } })

return {}
