// A case of "thermite plugin test" for cloudflare.webAnalytics.Rule, made up from Cloudflare's description by scripts/factory.
// It runs against the fake only: rules need a paid plan (docs: https://developers.cloudflare.com/web-analytics/limits/).

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.webAnalytics.Rule("case", {
  rulesetId: "thermite-test-ruleset-id",
  rules: [{ host: "thermite-test.dev.example.org", inclusive: true, isPaused: false, paths: ["/thermite-test"] }]
})

return {}
