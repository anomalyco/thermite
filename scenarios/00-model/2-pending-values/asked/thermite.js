// A question with one answer, used as data and not in a branch: the derivation hook answers it from the declared type.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const bucket = aws.s3.Bucket("data", {})
const db = aws.rds.Instance("main", { engine: "postgres", multiAz: true, masterUsername: "app", manageMasterUserPassword: true })
const cert = aws.acm.Certificate("site", { domainName: "shop.example", subjectAlternativeNames: ["www.shop.example"] })

const kind = typeof db.port
aws.ec2.Vpc("main", { cidrBlock: "10.0.0.0/16", tags: { kind } })

return {}
