// A try/catch can't swallow a cut: the plan stops where the list is asked for .map, and no catch runs.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const bucket = aws.s3.Bucket("data", {})
const db = aws.rds.Instance("main", { engine: "postgres", multiAz: true, masterUsername: "app", manageMasterUserPassword: true })
const cert = aws.acm.Certificate("site", { domainName: "shop.example", subjectAlternativeNames: ["www.shop.example"] })

let names = []
try {
  names = cert.validationRecords.map((record) => record.name)
} catch (error) {
  names = [] // looks harmless: it hides that the list isn't known yet
}
aws.ec2.Vpc("main", { cidrBlock: "10.0.0.0/16", tags: { names } })

return {}
