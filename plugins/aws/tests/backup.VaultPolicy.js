// A case: a backup vault with no recovery points and a policy that keeps its recovery points from being deleted, free.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const vault = aws.backup.Vault("guarded", { name: "thermite-test-guarded", tags })
aws.backup.VaultPolicy("guarded", {
  backupVaultName: "thermite-test-guarded",
  policy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Deny", Principal: { AWS: "*" }, Action: "backup:DeleteRecoveryPoint", Resource: "*" }] }),
}, { dependsOn: [vault] })

return {}
