// A case: two rules of an HTTP listener of an internal load balancer, each answering a path of a host with a fixed
// response; the rules free, the load balancer a few cents an hour for the minutes the test keeps it.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const vpc = aws.ec2.Vpc("ruled", { cidrBlock: "10.51.0.0/16", tags })
const a = aws.ec2.Subnet("ruled-a", { vpcId: vpc.id, cidrBlock: "10.51.1.0/24", availabilityZone: "us-east-1a", tags })
const b = aws.ec2.Subnet("ruled-b", { vpcId: vpc.id, cidrBlock: "10.51.2.0/24", availabilityZone: "us-east-1b", tags })
const balancer = aws.lb.LoadBalancer("ruled", { name: "thermite-test-ruled", internal: true, loadBalancerType: "application", subnets: [a.id, b.id], tags })
const listener = aws.lb.Listener("ruled", {
  loadBalancerArn: balancer.arn,
  port: 80,
  protocol: "HTTP",
  defaultActions: [{ type: "fixed-response", fixedResponse: { contentType: "text/plain", messageBody: "nothing here", statusCode: "404" } }],
  tags,
})
aws.lb.ListenerRule("health", {
  listenerArn: listener.arn,
  priority: 10,
  conditions: [{ pathPattern: { values: ["/health"] } }, { hostHeader: { values: ["thermite.test"] } }],
  actions: [{ type: "fixed-response", fixedResponse: { contentType: "text/plain", messageBody: "ok", statusCode: "200" } }],
  tags,
})
aws.alb.ListenerRule("ping", {
  listenerArn: listener.arn,
  priority: 20,
  conditions: [{ pathPattern: { values: ["/ping"] } }, { queryStrings: [{ key: "from", value: "thermite" }] }],
  actions: [{ type: "redirect", redirect: { path: "/health", statusCode: "HTTP_302" } }],
  tags,
})

return {}
