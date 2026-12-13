// A case of "thermite plugin test" for cloudflare.rulesets.AccountRuleset: the account's entrypoint of Bulk Redirects
// (kind root, phase http_request_redirect), which a free account has one of, with a rule that redirects the URLs of
// a list of its own, which is empty: no request is redirected. Its update says another description for the rule, in
// place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const redirects = cloudflare.lists.List("redirects", { name: "thermite_test_ruleset_redirects", kind: "redirect" })

const made = cloudflare.rulesets.AccountRuleset(
  "case",
  {
    name: "thermite-test-ruleset",
    kind: "root",
    phase: "http_request_redirect",
    description: "thermite-test bulk redirects",
    rules: [
      {
        action: "redirect",
        expression: "http.request.full_uri in $thermite_test_ruleset_redirects",
        description: "thermite-test: the redirects of the list",
        enabled: true,
        actionParameters: { fromList: { name: "thermite_test_ruleset_redirects", key: "http.request.full_uri" } },
      },
    ],
  },
  { dependsOn: [redirects] },
)

return { id: made.id }
