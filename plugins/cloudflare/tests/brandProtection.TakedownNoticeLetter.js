// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.brandProtection.TakedownNoticeLetter, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentTakedownNotice = cloudflare.cloudforceOne.TakedownNotice("parenttakedownnotice", {
  "domain": "thermite-test.dev.example.org"
})

const made = cloudflare.brandProtection.TakedownNoticeLetter("case", {
  "noticeId": parentTakedownNotice.id,
  "fields": {},
  "templateId": "thermite-test"
})

return { id: made.id }
