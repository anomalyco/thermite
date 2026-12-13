// A loop over a list whose length is known after apply: a plain cut. Nothing can be previewed.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const bucket = aws.s3.Bucket("data", {})
const db = aws.rds.Instance("main", { engine: "postgres", multiAz: true, masterUsername: "app", manageMasterUserPassword: true })
const cert = aws.acm.Certificate("site", { domainName: "shop.example", subjectAlternativeNames: ["www.shop.example"] })

for (const record of cert.validationRecords) {
  aws.dns.Record(`validate-${record.name}`, { zoneId: "zone-shop", type: record.type, name: record.name, content: record.value })
}

return {}
