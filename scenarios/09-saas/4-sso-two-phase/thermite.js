// Enterprise auth: a WorkOS SSO connection the customer finishes days later, and an Auth0 client, API and grant.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })
const workos = thermite.plugin("./plugins/fake", { account: "workos-anomaly", region: "global" })
const auth0 = thermite.plugin("./plugins/fake", { account: "auth0-anomaly", region: "us" })

const app = auth0.auth0.Client("web", { clientName: "web", appMetadata: { thermite: "shop/web" }, secretVersion: "1" })
const api = auth0.auth0.ResourceServer("billing", {
  identifier: "https://billing.anoma.ly",
  scopes: [{ value: "read:invoices" }, { value: "write:invoices" }],
})
// api.scopes echoes a prop, so it is known at plan and .map over it is not a cut. Its values say they came from
// the API, so the grant waits for it.
auth0.auth0.ClientGrant("web-billing", {
  clientId: app.clientId,
  audience: "https://billing.anoma.ly",
  scopes: api.scopes.map((scope) => scope.value),
})
auth0.auth0.User("dax-admin", {
  email: "alex@example.org",
  connection: "Username-Password-Authentication",
  password: aws.secrets.getSecret({ id: "auth0/admin" }).fields["password"],
  appMetadata: { thermite: "shop/dax-admin" },
})
aws.secretsmanager.Secret("auth0-client", { secretName: "auth0/web-client-secret", value: app.clientSecret })

const organization = workos.workos.Organization("acme", { organizationName: "Acme", domains: ["acme.test"] })
const sso = workos.workos.SsoConnection("acme-saml", { organizationId: organization.id, type: "SAML" })

// The connection becomes "linked" when the customer finishes, outside any deploy. A resource output would keep
// saying what it was at the last apply, so the state is a read: it asks today.
const connection = workos.workos.getConnection({ id: sso.id })
if (connection.state === "linked") {
  workos.workos.DirectoryUser("cto", { directoryId: sso.directoryId, email: "cto@acme.test" })
}

return { setupLink: sso.setupLink }
