// A string method that gives the placeholder back as it was is a cut where it is, not the value passed on whole.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const bucket = aws.s3.Bucket("data", {})
const db = aws.rds.Instance("main", { engine: "postgres", multiAz: true, masterUsername: "app", manageMasterUserPassword: true })
const cert = aws.acm.Certificate("site", { domainName: "shop.example", subjectAlternativeNames: ["www.shop.example"] })

const name = bucket.name.trim()
aws.ec2.Vpc("main", { cidrBlock: "10.0.0.0/16", tags: { name } })

return {}
