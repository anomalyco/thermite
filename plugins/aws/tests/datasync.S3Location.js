// A case: a bucket DataSync may copy into and out of, with the role it does it as.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const bucket = aws.s3.Bucket("synced", { tags })
const role = aws.iam.Role("synced", {
  assumeRolePolicy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Principal: { Service: "datasync.amazonaws.com" }, Action: "sts:AssumeRole" }] }),
  tags,
})
const access = aws.iam.RolePolicy("synced", {
  role: role.name,
  policy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Action: ["s3:GetBucketLocation", "s3:ListBucket", "s3:ListBucketMultipartUploads", "s3:*Object*"], Resource: [bucket.arn, bucket.arn + "/*"] }] }),
})
aws.datasync.S3Location("synced", { s3BucketArn: bucket.arn, subdirectory: "/thermite", s3Config: { bucketAccessRoleArn: role.arn }, tags }, { dependsOn: [access] })

return {}
