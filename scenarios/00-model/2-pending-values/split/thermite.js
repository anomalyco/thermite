// A built-in whose answer's type depends on the text is a cut where it is, not the placeholder's answer.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const bucket = aws.s3.Bucket("data", {})
const db = aws.rds.Instance("main", { engine: "postgres", multiAz: true, masterUsername: "app", manageMasterUserPassword: true })
const cert = aws.acm.Certificate("site", { domainName: "shop.example", subjectAlternativeNames: ["www.shop.example"] })

const fifth = typeof bucket.name.split(",")[5]
aws.ec2.Vpc("main", { cidrBlock: "10.0.0.0/16", tags: { fifth } })

return {}
