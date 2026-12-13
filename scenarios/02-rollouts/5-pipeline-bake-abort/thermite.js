// A weighted canary on a Lambda alias. The platform runs the shift and the rollback (D9); promoting is another
// deploy: an edit of one constant.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const canary = 0.1 // the share of traffic on the new version. 1 promotes it.

const code = thermite.asset("./src")
const role = aws.iam.Role("api", { service: "lambda.amazonaws.com" })
const fn = aws.lambda.Function("api", {
  code,
  runtime: "nodejs24.x",
  handler: "index.handler",
  role: role.arn,
  publish: true,
})
const alarm = aws.cloudwatch.Alarm("canary-errors", {
  namespace: "AWS/Lambda",
  metric: "Errors",
  threshold: 2,
  period: 60,
  evaluationPeriods: 2,
  dimensions: { FunctionName: fn.name, Resource: `${fn.name}:live`, ExecutedVersion: fn.version },
})

// The rollback target is what the alias serves today. It's a read, so the plan knows it and pins it.
// Whether this deploy shifts is decided by what is known at plan: the code the alias last promoted and the
// code in the working tree. Branching on fn.version instead would be a cut, because a new version is pending.
const live = aws.lambda.findAlias({ aliasName: "api-live" })
const shifting = live !== null && live.stableCode !== code.hash && canary < 1
aws.lambda.Alias("live", {
  functionName: fn.name,
  aliasName: "api-live",
  version: shifting ? live.version : fn.version,
  routing: shifting ? { version: fn.version, weight: canary } : {},
  stableCode: shifting ? live.stableCode : code.hash,
  deployment: { alarm: alarm.name, bakeMinutes: 240, rollback: true },
})

return { alias: "api-live", version: fn.version }
