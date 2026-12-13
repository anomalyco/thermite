// A small app on AWS: a function behind its own URL that answers with what a private bucket holds. A bucket and an
// object in it, a role the function runs as that may read the object and write its logs, a log group, the function,
// its URL and the permissions that make the URL public.
//
// Every resource is made through its own service's API by the aws plugin (plugins/aws). The account is the one the
// program names, and the plugin finds this machine's credentials for it: AWS_PROFILE, or the profile of
// ~/.aws/config whose account it is.

const aws = thermite.plugin("../../plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true", app: "thermite-example" }

const bucket = aws.s3.Bucket("assets", { tags })
aws.s3.BucketPublicAccessBlock("assets", { bucket: bucket.bucket, blockPublicAcls: true, blockPublicPolicy: true, ignorePublicAcls: true, restrictPublicBuckets: true })
const greeting = aws.s3.BucketObjectv2("greeting", { bucket: bucket.bucket, key: "hello.txt", content: "hello from thermite", contentType: "text/plain" })

const role = aws.iam.Role("fn", {
  assumeRolePolicy: JSON.stringify({
    Version: "2012-10-17",
    Statement: [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }],
  }),
  tags,
})
const logs = aws.cloudwatch.LogGroup("fn", { retentionInDays: 7, tags })

// Only into its own log group: a role that may make log groups (AWSLambdaBasicExecutionRole's) has Lambda make the
// group again when the function's last logs arrive after a destroy deleted it.
aws.iam.RolePolicy("run", {
  role: role.name,
  policy: JSON.stringify({
    Version: "2012-10-17",
    Statement: [
      { Effect: "Allow", Action: "s3:GetObject", Resource: `${bucket.arn}/${greeting.key}` },
      { Effect: "Allow", Action: ["logs:CreateLogStream", "logs:PutLogEvents"], Resource: `${logs.arn}:*` },
    ],
  }),
})

const fn = aws.lambda.Function("fn", {
  role: role.arn,
  runtime: "nodejs22.x",
  handler: "index.handler",
  code: thermite.asset("./fn"),
  timeout: 10,
  environment: { variables: { BUCKET: bucket.bucket, KEY: greeting.key } },
  loggingConfig: { logFormat: "Text", logGroup: logs.name },
  tags,
})

const url = aws.lambda.FunctionUrl("fn", { functionName: fn.name, authorizationType: "NONE" })
// A public URL needs both: the right to call the URL, and to invoke the function through it.
aws.lambda.Permission("url", { function: fn.name, action: "lambda:InvokeFunctionUrl", principal: "*", functionUrlAuthType: "NONE" })
aws.lambda.Permission("invoke", { function: fn.name, action: "lambda:InvokeFunction", principal: "*", invokedViaFunctionUrl: true })

return { url: url.functionUrl, bucket: bucket.bucket, function: fn.name }
