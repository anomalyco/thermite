// A case of "thermite plugin test" for cloudflare.access.CustomPage. Access custom pages need a Zero Trust Pay-as-you-go or Enterprise plan, so it runs against the fake only.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.access.CustomPage("case", {
  "name": "thermite-test-custom-page",
  "customHtml": "<html><body><h1>Access Denied</h1></body></html>",
  "type": "forbidden"
})

return { id: made.id }
