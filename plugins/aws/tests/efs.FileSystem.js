// A case: an encrypted file system with an access point, a policy and a mount target in a subnet.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const fs = aws.efs.FileSystem("shared", { encrypted: true, performanceMode: "generalPurpose", throughputMode: "bursting", tags })
aws.efs.AccessPoint("app", { fileSystemId: fs.id, posixUser: { uid: 1000, gid: 1000 }, rootDirectory: { path: "/app", creationInfo: { ownerUid: 1000, ownerGid: 1000, permissions: "755" } }, tags })
aws.efs.FileSystemPolicy("tls", {
  fileSystemId: fs.id,
  policy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Sid: "tls", Effect: "Deny", Principal: { AWS: "*" }, Action: "*", Resource: fs.arn, Condition: { Bool: { "aws:SecureTransport": "false" } } }] }),
})
const vpc = aws.ec2.Vpc("shared", { cidrBlock: "10.42.0.0/16", tags })
const subnet = aws.ec2.Subnet("shared", { vpcId: vpc.id, cidrBlock: "10.42.1.0/24", tags })
aws.efs.MountTarget("shared", { fileSystemId: fs.id, subnetId: subnet.id })

return {}
