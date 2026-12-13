const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

aws.scheduler.ScheduleGroup("jobs", { tags: { "thermite:test": "true", team: "ops" } })

return {}
