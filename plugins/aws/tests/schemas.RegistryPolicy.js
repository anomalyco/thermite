// A case: a schema registry and its resource policy, which lets the account read its schemas, both free.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const registry = aws.schemas.Registry("shared", { name: "thermite-test-shared", description: "made by the thermite tests", tags })
aws.schemas.RegistryPolicy("shared", {
  registryName: "thermite-test-shared",
  policy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Sid: "read", Effect: "Allow", Principal: { AWS: "arn:aws:iam::123456789012:root" }, Action: "schemas:DescribeSchema", Resource: "arn:aws:schemas:us-east-1:123456789012:schema/thermite-test-shared/*" }] }),
}, { dependsOn: [registry] })

return {}
