// A branch on text with something around its pending part is no cut, wherever the text was made: its parts say so.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const bucket = aws.s3.Bucket("data", {})
const db = aws.rds.Instance("main", { engine: "postgres", multiAz: true, masterUsername: "app", manageMasterUserPassword: true })
const cert = aws.acm.Certificate("site", { domainName: "shop.example", subjectAlternativeNames: ["www.shop.example"] })

let url = "http://localhost/"
url = `https://${db.endpoint}/`
if (url) aws.ec2.Vpc("main", { cidrBlock: "10.0.0.0/16", tags: { url } })

return {}
