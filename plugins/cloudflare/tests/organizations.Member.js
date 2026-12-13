// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.organizations.Member, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentOrganization = cloudflare.organizations.Organization("parentorganization", {})

const made = cloudflare.organizations.Member("case", {
  "organizationId": parentOrganization.id,
  "member": {
    "user": {
      "email": "thermite-test@example.com"
    }
  }
})

return { id: made.id }
