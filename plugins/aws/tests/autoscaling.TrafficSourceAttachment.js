// A case: a target group attached to an Auto Scaling group two ways, as a traffic source and as an attachment, against
// the fake: the group is named, not made.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const group = "thermite-test-workers"
aws.autoscaling.TrafficSourceAttachment("web", {
  autoscalingGroupName: group,
  trafficSource: { identifier: "arn:aws:elasticloadbalancing:us-east-1:123456789012:targetgroup/thermite-test-web/0123456789abcdef", type: "elbv2" },
})
aws.autoscaling.Attachment("api", {
  autoscalingGroupName: group,
  lbTargetGroupArn: "arn:aws:elasticloadbalancing:us-east-1:123456789012:targetgroup/thermite-test-api/0123456789abcdef",
})

return {}
