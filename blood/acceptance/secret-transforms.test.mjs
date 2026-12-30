import assert from "node:assert/strict"
import test from "node:test"
import { loopback, project } from "./providers-fixture.mjs"

test("driver base64 transforms (btoa, Buffer, TextEncoder) and nested JSON.stringify send real secret bytes", async t => {
  const received = []
  const api = await loopback(t, (req) => {
    received.push({ path: req.path, body: req.body })
    if (req.path === "/issue") {
      return { status: 200, body: { token: "sealed-from-api-99" } }
    }
    return { status: 201, body: { id: "bm-1" } }
  })

  const p = project(t)
  const tskey = "tskey-auth-kTest123456"
  const bgpPass = 'bgp"pass\\line\nnext'
  p.hidden.push(tskey, bgpPass, "sealed-from-api-99")

  p.write("plugins/cloud/manifest.json", JSON.stringify({ name: "cloud", contract: 1, config: {}, ctx: "cloud" }))
  p.write("plugins/cloud/types.json", JSON.stringify({
    "cloud.Server": {
      props: {
        userData: { type: "string", required: true, secret: true },
        utf8UserData: { type: "string", required: true, secret: true },
        nestedSecret: { type: "string", required: true, secret: true },
      },
      outputs: { id: "string" },
      errors: [],
      delete: { kind: "none" },
      recovery: "upsert",
    },
  }))
  p.write("plugins/cloud/driver.js", `
export async function apply({ props }) {
  if (!props.userData || typeof props.userData !== "string") {
    throw new Error("missing userData")
  }
  const issued = await (await fetch("${api.url}/issue", { seal: ["$.token"] })).json()
  const te = new TextEncoder()
  const payload = {
    btoa_data: btoa(props.userData),
    buf_data: Buffer.from(props.utf8UserData, "utf8").toString("base64"),
    te_data: te.encode(props.utf8UserData).toBase64(),
    sealed_b64: btoa("tok=" + issued.token),
    nested_json: JSON.stringify({ secret: props.nestedSecret }),
  }
  const res = await fetch("${api.url}/v2/bare-metals", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  })
  const data = await res.json()
  return { physical: data.id, outputs: { id: data.id } }
}
export async function read() { return null }
export async function destroy() {}
`)
  await p.start(`
const cloud = thermite.plugin("./plugins/cloud", {})
const ts = thermite.secret("tskey")
const bgp = thermite.secret("bgp")
const yaml = "#cloud-config\\ntailscale: " + ts + "\\nbgp: " + bgp + "\\n"
const utf8Yaml = "# café 🚀\\ntailscale: " + ts + "\\nbgp: " + bgp + "\\n"
const s = cloud.Server("web", {
  userData: yaml,
  utf8UserData: utf8Yaml,
  nestedSecret: bgp,
})
return { id: s.id }
`)
  await p.run(["secret", "set", "tskey", "--stage", "dev", "--json"], 0, tskey)
  await p.run(["secret", "set", "bgp", "--stage", "dev", "--json"], 0, bgpPass)
  await p.stage("apply")

  const bm = received.find(r => r.path === "/v2/bare-metals")
  assert.ok(bm, "expected POST /v2/bare-metals")
  const parsed = typeof bm.body === "string" ? JSON.parse(bm.body) : bm.body
  const rawBody = typeof bm.body === "string" ? bm.body : JSON.stringify(bm.body)
  const expectedYaml = `#cloud-config\ntailscale: ${tskey}\nbgp: ${bgpPass}\n`
  const expectedUtf8Yaml = `# café 🚀\ntailscale: ${tskey}\nbgp: ${bgpPass}\n`

  assert.equal(Buffer.from(parsed.btoa_data, "base64").toString("utf8"), expectedYaml)
  assert.equal(Buffer.from(parsed.buf_data, "base64").toString("utf8"), expectedUtf8Yaml)
  assert.equal(Buffer.from(parsed.te_data, "base64").toString("utf8"), expectedUtf8Yaml)
  assert.equal(Buffer.from(parsed.sealed_b64, "base64").toString("utf8"), "tok=sealed-from-api-99")
  assert.deepEqual(JSON.parse(parsed.nested_json), { secret: bgpPass })
  assert.ok(!rawBody.includes("__s"), "raw secret placeholder token must never reach the server")
})

test("driver fails closed on unsupported secret operations instead of mangling tokens", async t => {
  const received = []
  const api = await loopback(t, (req) => {
    received.push({ path: req.path, body: req.body })
    return { status: 201, body: { id: "bad-1" } }
  })

  for (const [label, body] of [
    ["slice", `const bad = props.secret.slice(0, 4); await fetch("${api.url}/leak", { method: "POST", body: bad });`],
    ["loop", `let out = ""; for (let i = 0; i < props.secret.length; i++) out += props.secret[i]; await fetch("${api.url}/leak", { method: "POST", body: out });`],
    ["sealed-slice", `const r = await (await fetch("${api.url}/issue", { seal: ["$.token"] })).json(); const bad = r.token.slice(0, 4); await fetch("${api.url}/leak", { method: "POST", body: bad });`],
  ]) {
    const p = project(t)
    p.write("plugins/bad/manifest.json", JSON.stringify({ name: "bad", contract: 1, config: {}, ctx: "bad" }))
    p.write("plugins/bad/types.json", JSON.stringify({
      "bad.Item": {
        props: { secret: { type: "string", required: true, secret: true } },
        outputs: { id: "string" },
        errors: [],
        delete: { kind: "none" },
        recovery: "upsert",
      },
    }))
    p.write("plugins/bad/driver.js", `
export async function apply({ props }) {
  ${body}
  return { physical: "bad-1", outputs: { id: "bad-1" } }
}
export async function read() { return null }
export async function destroy() {}
`)
    await p.start(`
const bad = thermite.plugin("./plugins/bad", {})
bad.Item("x", { secret: thermite.secret("tok") })
return {}
`)
    await p.run(["secret", "set", "tok", "--stage", "dev", "--json"], 0, "super-secret-value")
    const res = await p.stage("apply", 1)
    assert.equal(res.outcome, "failed", `${label}: expected apply to fail closed`)
    assert.ok(!received.some(r => r.path === "/leak"), `${label}: driver must not send mangled secret to /leak`)
  }
})
test("nested JSON.stringify double-escapes secrets for application/x-amz-json-1.1 and matches digest", async t => {
  const { createHash } = await import("node:crypto")
  const received = []
  const api = await loopback(t, (req) => {
    received.push({ headers: req.headers, body: req.raw })
    return { status: 200, body: { VersionId: "v1" } }
  })

  const p = project(t)
  const pem = "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC\nline3\\end\n-----END PRIVATE KEY-----"
  const jwk = JSON.stringify({ kty: "OKP", crv: "Ed25519", d: "secret-d-value", x: "pub-x" })
  p.hidden.push(pem, jwk)

  p.write("plugins/sm/manifest.json", JSON.stringify({ name: "sm", contract: 1, config: {}, ctx: "sm" }))
  p.write("plugins/sm/types.json", JSON.stringify({
    "sm.Secret": {
      props: {
        pem: { type: "string", required: true, secret: true },
        jwk: { type: "string", required: true, secret: true },
      },
      outputs: { version: "string", digest: "string" },
      errors: [],
      delete: { kind: "none" },
      recovery: "upsert",
    },
  }))
  p.write("plugins/sm/driver.js", `
export async function apply({ props }) {
  const secretString = JSON.stringify({ PEM: props.pem, JWK: props.jwk })
  const body = JSON.stringify({ Name: "app/env", SecretString: secretString })
  const ct = "application/x-amz-json-1.1"
  const buf = await crypto.subtle.digest({ name: "SHA-256", contentType: ct, seal: false }, new TextEncoder().encode(body))
  const digest = [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("")
  const res = await fetch("${api.url}/", {
    method: "POST",
    headers: { "content-type": ct, "x-amz-target": "secretsmanager.CreateSecret", "x-amz-content-sha256": digest },
    body,
  })
  const data = await res.json()
  return { physical: "app/env", outputs: { version: data.VersionId, digest } }
}
export async function read() { return null }
export async function destroy() {}
`)
  await p.start(`
const sm = thermite.plugin("./plugins/sm", {})
sm.Secret("env", { pem: thermite.secret("pem"), jwk: thermite.secret("jwk") })
return {}
`)
  await p.run(["secret", "set", "pem", "--stage", "dev", "--json"], 0, pem)
  await p.run(["secret", "set", "jwk", "--stage", "dev", "--json"], 0, jwk)
  await p.stage("apply")

  assert.equal(received.length, 1)
  const rawBody = received[0].body
  assert.ok(!rawBody.includes("__s"), "raw secret placeholder token must never reach the server")
  const outer = JSON.parse(rawBody)
  const inner = JSON.parse(outer.SecretString)
  assert.equal(inner.PEM, pem)
  assert.equal(inner.JWK, jwk)
  const expectedDigest = createHash("sha256").update(rawBody, "utf8").digest("hex")
  assert.equal(received[0].headers["x-amz-content-sha256"], expectedDigest)
})