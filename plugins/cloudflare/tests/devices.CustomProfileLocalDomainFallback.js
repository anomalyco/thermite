// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.devices.CustomProfileLocalDomainFallback, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentCustomProfile = cloudflare.devices.CustomProfile("parentcustomprofile", {})

const made = cloudflare.devices.CustomProfileLocalDomainFallback("case", {
  "policyId": parentCustomProfile.id
})

return {}
