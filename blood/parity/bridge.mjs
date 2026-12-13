// These cases were compared live and have no goldens. See workers/bridge.md for the accepted
// programs and early errors. Compute the lock independently from the input bytes.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync, readdirSync } from "node:fs"
import { join, relative } from "node:path"

function folderHash(dir) {
  const hash = createHash("sha256")
  const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter(f => f.isFile())
  for (const path of files.map(f => relative(dir, join(f.parentPath, f.name))).sort()) {
    const data = readFileSync(join(dir, path))
    const size = Buffer.alloc(8)
    size.writeBigUInt64BE(BigInt(data.length))
    hash.update(path).update("\0").update(size).update(data)
  }
  return "sha256:" + hash.digest("hex")
}

const invalid = {
  syntax: /parse|syntax/i,
  unterminated: /unterminated/i,
  "import-broken": /Expected .?\).? but found .?EOF/i,
  "import-missing": /nope\.js.*not in the plugin/,
  "import-leaves": /leaves the plugin/,
  "import-node": /node:fs/,
  "plan-clock": /E_NONDETERMINISTIC/,
  "duplicate-params": /Argument name clash/,
  "bad-regex": /Unterminated group/,
  "top-await": /Top-level.*await/,
  "super-call": /super\(\).*subclass/,
  "stray-break": /Unsyntactic break/,
  "let-twice": /already been declared/,
  "strict-octal": /Invalid number/,
}

export function checkBridge(c, dir, got) {
  const test = c.fixture.slice("plugin-load-".length)
  const result = JSON.parse(got.stdout)
  assert.equal(got.stderr, "")
  if (invalid[test]) {
    assert.equal(got.code, 1)
    assert.equal(result.diagnostics.length, 1)
    const [error] = result.diagnostics
    assert.equal(error.code, "E_PLUGIN_LOAD")
    assert.match(error.message, invalid[test])
    assert.match(error.message, /^<dir>\/\.\/p\/.*\.js: /)
    assert.equal(error.fix, "fix the plugin folder")
    return
  }
  assert.ok(["repo", "ok", "top-return", "driver-clock", "big-import", "let-as-name"].includes(test), test)
  assert.equal(got.code, 0)
  const plugins = {}
  for (const name of test === "repo" ? ["aws", "cloudflare", "github", "latitude"] : ["x"]) {
    const source = test === "repo" ? "./plugins/" + name : "./p"
    plugins[source] = { name, hash: folderHash(join(dir, source)) }
  }
  assert.deepEqual(result.plugins, plugins)
  assert.deepEqual(result.added, Object.keys(plugins))
  assert.deepEqual(result.removed, [])
  if (test === "repo") {
    assert.deepEqual(JSON.parse(got.files["thermite.lock"]), { ...result.project, thermite: result.thermite, backend: result.backend, plugins })
  }
}
