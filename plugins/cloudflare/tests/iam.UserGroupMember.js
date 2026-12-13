// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.iam.UserGroupMember, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentUserGroup = cloudflare.iam.UserGroup("parentusergroup", {})

const made = cloudflare.iam.UserGroupMember("case", {
  "userGroupId": parentUserGroup.id
})

return { id: made.id }
