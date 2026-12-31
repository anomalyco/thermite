// These cases were compared live and have no goldens. See workers/bridge.md for the accepted
// programs and early errors. Compute the lock independently from the input bytes.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join, relative } from "node:path"

function folderHash(dir, skipTypes = false) {
  const hash = createHash("sha256")
  const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter(f => f.isFile())
  for (const path of files.map(f => relative(dir, join(f.parentPath, f.name))).sort()) {
    if (skipTypes && (path === "types.json" || path.startsWith("types/"))) continue
    const data = readFileSync(join(dir, path))
    const size = Buffer.alloc(8)
    size.writeBigUInt64BE(BigInt(data.length))
    hash.update(path).update("\0").update(size).update(data)
  }
  return "sha256:" + hash.digest("hex")
}

// Check every indexed range against the original JSON, independently of the
// host's offset scanner. A digest of the index alone wouldn't catch omissions.
function verifyCatalog(dir, catalogDir, pin) {
  const single = join(dir, "types.json")
  const split = !existsSync(single)
  let data
  let rels = []
  let bufs = []
  let expectedDefaults
  const types = {}
  const expectedOrder = []
  if (!split) {
    data = readFileSync(single)
    if (data.length < 1 << 20) return
    const parsed = JSON.parse(data)
    expectedDefaults = parsed.$defaults
    for (const [k, v] of Object.entries(parsed)) {
      if (k === "$defaults") continue
      types[k] = v
      expectedOrder.push(k)
    }
  } else {
    rels = readdirSync(join(dir, "types")).sort().map(name => "types/" + name)
    bufs = rels.map(rel => readFileSync(join(dir, rel)))
    const total = bufs.reduce((n, b) => n + b.length, 0)
    if (total < 1 << 20) return
    for (const buf of bufs) {
      const parsed = JSON.parse(buf)
      for (const [k, v] of Object.entries(parsed)) {
        if (k === "$defaults") { expectedDefaults = v; continue }
        types[k] = v
        expectedOrder.push(k)
      }
    }
  }
  const file = readFileSync(join(catalogDir, pin.hash.replace(":", "-") + ".json"))
  const index = JSON.parse(file)
  assert.equal(index.pack, pin.hash)
  assert.equal(index.code, folderHash(dir, true))
  if (!split) {
    assert.equal(index.size, data.length)
  } else {
    assert.deepEqual(index.files, rels.map((rel, i) => [rel, bufs[i].length]))
  }
  assert.deepEqual(index.defaults, expectedDefaults)
  assert.deepEqual(index.entries.map(row => row[0]), expectedOrder)
  for (const row of index.entries) {
    assert.equal(row.length, split ? 6 : 5)
    const [name, read, start, size, hash, fileIdx] = row
    const src = split ? bufs[fileIdx] : data
    const bytes = src.subarray(start, start + size)
    assert.equal(createHash("sha256").update(bytes).digest("hex"), hash)
    assert.equal(read, types[name].kind === "read")
    assert.deepEqual(JSON.parse(bytes), types[name])
  }
  pin.catalog = "sha256:" + createHash("sha256").update(file).digest("hex")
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
    if (test === "repo") verifyCatalog(join(dir, source), got.catalogDir, plugins[source])
  }
  assert.deepEqual(result.plugins, plugins)
  assert.deepEqual(result.added, Object.keys(plugins))
  assert.deepEqual(result.removed, [])
  if (test === "repo") {
    assert.deepEqual(JSON.parse(got.files["thermite.lock"]), { ...result.project, thermite: result.thermite, backend: result.backend, plugins })
  }
}
