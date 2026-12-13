// A case: a table thermite names, billed per request, with a sort key and a time to live.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const table = aws.dynamodb.Table("table", {
  billingMode: "PAY_PER_REQUEST",
  hashKey: "pk",
  rangeKey: "sk",
  attributes: [{ name: "pk", type: "S" }, { name: "sk", type: "S" }],
  ttl: { attributeName: "expires", enabled: true },
  tags: { "thermite:test": "true" },
})
aws.dynamodb.ResourcePolicy("table", {
  resourceArn: table.arn,
  policy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Sid: "reader", Effect: "Allow", Principal: { AWS: "arn:aws:iam::123456789012:root" }, Action: "dynamodb:GetItem", Resource: table.arn }] }),
})

return { arn: table.arn }
