const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const layer = aws.lambda.LayerVersion("shared", { layerName: "thermite-test-shared", code: thermite.asset("./plugins/aws/tests/fn"), compatibleRuntimes: ["nodejs22.x"], description: "made again by the thermite tests" })

return { layer: layer.arn, version: layer.version }
