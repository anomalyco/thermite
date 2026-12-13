// A case: a file system's backup policy, off, as AWS Backup would charge for what it backs up.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const fs = aws.efs.FileSystem("backups", { tags })
aws.efs.BackupPolicy("backups", { fileSystemId: fs.id, backupPolicy: { status: "DISABLED" } })

return {}
