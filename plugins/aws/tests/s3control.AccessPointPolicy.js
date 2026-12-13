// A case: an access point of a bucket and its policy, which lets the account read through it, all free. The access
// point's name is thermite's, so that each stage a check runs in has its own: an access point's name is the account's.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const bucket = aws.s3.Bucket("pointed", { tags })
const point = aws.s3.AccessPoint("reader", { bucket: bucket.bucket })
aws.s3control.AccessPointPolicy("reader", {
  accessPointArn: point.arn,
  policy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Principal: { AWS: "arn:aws:iam::123456789012:root" }, Action: "s3:GetObject", Resource: `${point.arn}/object/*` }] }),
})

return {}
