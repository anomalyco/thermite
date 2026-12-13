// A case: an S3 gateway endpoint of a VPC with a policy of its own, both free.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const vpc = aws.ec2.Vpc("endpoint", { cidrBlock: "10.48.0.0/16", tags })
const endpoint = aws.ec2.VpcEndpoint("s3", { vpcId: vpc.id, serviceName: "com.amazonaws.us-east-1.s3", vpcEndpointType: "Gateway", tags })
aws.ec2.VpcEndpointPolicy("s3", {
  vpcEndpointId: endpoint.id,
  policy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Principal: "*", Action: "s3:GetObject", Resource: "*" }] }),
})

return {}
