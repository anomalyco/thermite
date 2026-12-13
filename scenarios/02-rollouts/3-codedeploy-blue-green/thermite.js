// ECS blue/green through CodeDeploy. A deployment is a run, not a steady state: the resource is replaced per
// revision, waits at "ready", and the promotion is another deploy.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const image = aws.build.Build("api", { cwd: "./svc", command: ["docker", "buildx", "build", "--push", "."], inputs: [thermite.asset("./svc").hash], output: "image" })
const task = aws.ecs.TaskDefinition("api", { family: "api", image: image.digest, port: 8080 })

const vpc = aws.ec2.Vpc("main", { cidrBlock: "10.0.0.0/16" })
const blue = aws.elb.TargetGroup("blue", { vpcId: vpc.id, port: 8080 })
const green = aws.elb.TargetGroup("green", { vpcId: vpc.id, port: 8080 })
const balancer = aws.elb.LoadBalancer("main", { scheme: "internet-facing" })
aws.elb.Listener("http", { loadBalancerArn: balancer.arn, port: 80, targetGroupArn: blue.arn })
const test = aws.elb.Listener("test", { loadBalancerArn: balancer.arn, port: 8081, targetGroupArn: green.arn })

const cluster = aws.ecs.Cluster("main", {})
const service = aws.ecs.Service("api", { cluster: cluster.name, taskDefinition: task.arnWithRevision, desiredCount: 3, controller: "CODE_DEPLOY" })
const alarm = aws.cloudwatch.Alarm("canary-5xx", { namespace: "AWS/ELB", metric: "HTTPCode_Target_5XX_Count", threshold: 1, period: 60, evaluationPeriods: 1 })
const group = aws.codedeploy.DeploymentGroup("api", {
  clusterName: cluster.name,
  serviceName: service.name,
  testListenerArn: test.arn,
  alarmName: alarm.name,
  strategy: { shift: "TimeBasedLinear", step: 10, wait: "STOP_AND_WAIT", terminationWaitMinutes: 60, autoRollback: true },
})

aws.codedeploy.Deployment("release", {
  group: group.name,
  revision: task.arnWithRevision, // a new revision is a new deployment: this prop forces a replace
  appspec: { service: service.name, containerPort: 8080 },
  promote: false,
})

return { blue: blue.arn, green: green.arn }
