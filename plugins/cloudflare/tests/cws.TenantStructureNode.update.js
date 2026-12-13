// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.cws.TenantStructureNode, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentTenantStructure = cloudflare.cws.TenantStructure("parenttenantstructure", {
  "application": "aws"
})

const made = cloudflare.cws.TenantStructureNode("case", {
  "structureId": parentTenantStructure.id,
  "nativeId": "thermite-test-updated",
  "nodeKind": "thermite-test"
})

return { id: made.id }
