// A case: a disabled Route 53 health check, which probes nothing (Route 53 won't check an address of a documentation
// range).

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
aws.route53.HealthCheck("probe", { type: "HTTP", ipAddress: "1.1.1.1", port: 80, resourcePath: "/thermite-test-health", requestInterval: 30, failureThreshold: 3, disabled: true })

return {}
