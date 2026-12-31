// In-memory wire fixture. No SDK, credential lookup or outbound connections.
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { createHash, createHmac, randomBytes } from "node:crypto"
import { once } from "node:events"
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { isDeepStrictEqual } from "node:util"

export const bucket = "thermite-test-state"
export const credentials = {
  AWS_ACCESS_KEY_ID: "THERMITEFAKEACCESS",
  AWS_SECRET_ACCESS_KEY: "synthetic-signing-key-only",
  AWS_SESSION_TOKEN: "synthetic/session+token=",
}
const hash = data => createHash("sha256").update(data).digest("hex")
const mac = (key, data) => createHmac("sha256", key).update(data).digest()
const encode = s => encodeURIComponent(s).replace(/[!'()*]/g, c => "%" + c.charCodeAt().toString(16).toUpperCase())

export function verify(service, method, url, headers, body) {
  const auth = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/([^,]+),\s*SignedHeaders=([^,]+),\s*Signature=([a-f0-9]{64})$/.exec(headers.authorization)
  assert.ok(auth, "malformed Authorization")
  const [, access, scope, signed, signature] = auth
  const date = headers["x-amz-date"]
  assert.match(date, /^\d{8}T\d{6}Z$/)
  assert.equal(access, credentials.AWS_ACCESS_KEY_ID)
  assert.equal(scope, `${date.slice(0, 8)}/us-east-1/${service}/aws4_request`)
  assert.equal(headers["x-amz-security-token"], credentials.AWS_SESSION_TOKEN)
  const names = signed.split(";")
  assert.deepEqual(names, [...new Set(names)].sort())
  for (const name of ["host", "x-amz-date", "x-amz-security-token", ...(service === "kms" ? ["x-amz-target"] : [])]) {
    assert.ok(names.includes(name), `unsigned ${name}`)
  }
  const digest = hash(body)
  if (service === "s3" || headers["x-amz-content-sha256"]) assert.equal(headers["x-amz-content-sha256"], digest)
  const path = url.pathname.split("/").map(part => encode(decodeURIComponent(part))).join("/")
  const query = [...url.searchParams].map(([key, value]) => [encode(key), encode(value)])
    .sort(([a, x], [b, y]) => a === b ? (x < y ? -1 : x > y ? 1 : 0) : a < b ? -1 : 1)
    .map(pair => pair.join("=")).join("&")
  const fields = names.map(name => `${name}:${headers[name].trim().replace(/\s+/g, " ")}\n`).join("")
  const request = [method, path, query, fields, signed, digest].join("\n")
  const key = scope.split("/").reduce(mac, "AWS4" + credentials.AWS_SECRET_ACCESS_KEY)
  assert.equal(signature, mac(key, ["AWS4-HMAC-SHA256", date, scope, hash(request)].join("\n")).toString("hex"))
}

const xml = s => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
const error = (status, code) => ({ status, body: `<Error><Code>${code}</Code><Message>${code}</Message></Error>` })
const kmsError = code => ({ status: 400, body: { __type: code, message: code } })
const keyArn = "arn:aws:kms:us-east-1:000000000000:key/00000000-0000-0000-0000-000000000001"

export class Backend {
  objects = new Map()
  keys = new Map()
  aliases = new Map([["alias/thermite", keyArn]])
  createdKeys = new Set([keyArn])
  scheduledDeletions = []
  calls = []
  errors = []
  nextKey = 2
  delay = 0
  bucketExists = true
  bucketRace = false
  bucketTaken = false
  bucketConfig = {
    locationConstraint: null,
    publicAccessBlock: null,
    versioning: null,
    ownershipControls: null,
    encryption: null,
  }
  denyS3 = false
  denyDecrypt = false
  aliasRace = false
  conflict = false
  beforePut
  denyPut

  s3(method, url, headers, body) {
    const [, name, ...parts] = decodeURIComponent(url.pathname).split("/")
    assert.equal(name, bucket)
    const key = parts.join("/")
    if (this.denyS3) return error(403, "AccessDenied")
    if (!key && method === "HEAD") {
      return this.bucketExists ? { status: 200 } : error(404, "NoSuchBucket")
    }
    if (!key && method === "PUT") {
      const q = url.searchParams
      const text = body.toString("utf8")
      if (q.has("publicAccessBlock")) {
        if (!this.bucketExists) return error(404, "NoSuchBucket")
        this.bucketConfig.publicAccessBlock = text
        return { status: 200 }
      }
      if (q.has("versioning")) {
        if (!this.bucketExists) return error(404, "NoSuchBucket")
        this.bucketConfig.versioning = text
        return { status: 200 }
      }
      if (q.has("ownershipControls")) {
        if (!this.bucketExists) return error(404, "NoSuchBucket")
        this.bucketConfig.ownershipControls = text
        return { status: 200 }
      }
      if (q.has("encryption")) {
        if (!this.bucketExists) return error(404, "NoSuchBucket")
        this.bucketConfig.encryption = text
        return { status: 200 }
      }
      if (this.bucketTaken) return error(409, "BucketAlreadyExists")
      if (this.bucketRace) {
        this.bucketRace = false
        this.bucketExists = true
        return error(409, "BucketAlreadyOwnedByYou")
      }
      this.bucketExists = true
      this.bucketConfig.locationConstraint = text
      return { status: 200 }
    }
    if (!this.bucketExists) return error(404, "NoSuchBucket")
    if (method === "GET" && !key) {
      const q = url.searchParams
      assert.equal(q.get("list-type"), "2")
      const prefix = q.get("prefix") ?? ""
      const delimiter = q.get("delimiter")
      const groups = new Set()
      const items = []
      for (const k of [...this.objects.keys()].sort()) {
        if (!k.startsWith(prefix)) continue
        const split = delimiter ? k.indexOf(delimiter, prefix.length) : -1
        if (split >= 0) groups.add(k.slice(0, split + delimiter.length))
        else {
          const obj = this.objects.get(k)
          items.push(`<Contents><Key>${xml(k)}</Key><ETag>${obj.etag}</ETag><Size>${obj.body.length}</Size></Contents>`)
        }
      }
      for (const group of groups) items.push(`<CommonPrefixes><Prefix>${xml(group)}</Prefix></CommonPrefixes>`)
      return { status: 200, body: `<?xml version="1.0" encoding="UTF-8"?>
<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Name>${bucket}</Name><Prefix>${xml(prefix)}</Prefix><KeyCount>${items.length}</KeyCount><IsTruncated>false</IsTruncated>${items.join("")}</ListBucketResult>` }
    }
    assert.ok(key)
    if (method === "PUT") {
      if (key.includes("/journal/")) {
        assert.match(key, /\/journal\/[0-9a-f]{32}\/(journal|snapshots|blobs)\/[0-9a-f]{64}\.json$/)
        assert.ok(key.endsWith(`/${hash(body)}.json`), "journal object digest differs from its key")
        assert.equal(headers["if-none-match"], "*")
      }
      this.beforePut?.(key, body)
      if (this.denyPut?.(key, body)) return error(403, "AccessDenied")
    }
    const current = this.objects.get(key)
    const match = headers["if-match"]
    const none = headers["if-none-match"]
    if (match && (!current || (match !== "*" && match !== current.etag))) return error(412, "PreconditionFailed")
    if (none && current && (none === "*" || none === current.etag)) return error(412, "PreconditionFailed")
    if (method === "HEAD") return current ? { status: 200, etag: current.etag } : error(404, "NoSuchKey")
    if (method === "GET") return current ? { status: 200, ...current } : error(404, "NoSuchKey")
    if (method === "DELETE") {
      this.objects.delete(key)
      return { status: 204 }
    }
    assert.equal(method, "PUT")
    if (this.conflict && current && match) {
      this.conflict = false
      return error(412, "PreconditionFailed")
    }
    const etag = `"${hash(body).slice(0, 32)}"`
    this.objects.set(key, { body, etag })
    return { status: 200, etag }
  }

  kmsResolve(keyId) {
    if (!keyId) return null
    if (this.aliases.has(keyId)) return this.aliases.get(keyId)
    if (this.createdKeys.has(keyId)) return keyId
    const byId = `arn:aws:kms:us-east-1:000000000000:key/${keyId}`
    return this.createdKeys.has(byId) ? byId : null
  }

  kms(target, input) {
    if (target === "TrentService.CreateKey") {
      assert.equal(input.KeySpec, "SYMMETRIC_DEFAULT")
      assert.equal(input.KeyUsage, "ENCRYPT_DECRYPT")
      const id = `00000000-0000-0000-0000-${String(this.nextKey++).padStart(12, "0")}`
      const arn = `arn:aws:kms:us-east-1:000000000000:key/${id}`
      this.createdKeys.add(arn)
      return { status: 200, body: { KeyMetadata: { KeyId: id, Arn: arn } } }
    }
    if (target === "TrentService.CreateAlias") {
      const { AliasName, TargetKeyId } = input
      assert.match(AliasName, /^alias\//)
      const resolved = this.kmsResolve(TargetKeyId)
      if (!resolved) return kmsError("NotFoundException")
      if (this.aliasRace) {
        this.aliasRace = false
        // Simulate a concurrent writer creating the alias first on a different CMK.
        const winner = this.kms("TrentService.CreateKey", { KeySpec: "SYMMETRIC_DEFAULT", KeyUsage: "ENCRYPT_DECRYPT" }).body.KeyMetadata
        this.aliases.set(AliasName, winner.Arn)
        return kmsError("AlreadyExistsException")
      }
      if (this.aliases.has(AliasName)) return kmsError("AlreadyExistsException")
      this.aliases.set(AliasName, resolved)
      // Real AWS KMS returns 200 with an empty body for CreateAlias.
      return { status: 200, body: null }
    }
    if (target === "TrentService.ScheduleKeyDeletion") {
      const { KeyId, PendingWindowInDays } = input
      assert.ok(PendingWindowInDays >= 7 && PendingWindowInDays <= 30)
      const resolved = this.kmsResolve(KeyId)
      if (!resolved) return kmsError("NotFoundException")
      this.scheduledDeletions.push(resolved)
      return { status: 200, body: { KeyId: resolved, PendingWindowInDays } }
    }
    const { EncryptionContext: context, KeyId, CiphertextBlob } = input
    assert.ok(context && Object.keys(context).length && Object.values(context).every(v => typeof v === "string"))
    if (target === "TrentService.GenerateDataKey") {
      const resolved = this.kmsResolve(KeyId)
      if (!resolved) return kmsError("NotFoundException")
      assert.equal(input.KeySpec, "AES_256")
      const blob = randomBytes(64).toString("base64")
      const bytes = randomBytes(32)
      this.keys.set(blob, { bytes, context, keyArn: resolved })
      return { status: 200, body: { KeyId: resolved, CiphertextBlob: blob, Plaintext: bytes.toString("base64") } }
    }
    assert.equal(target, "TrentService.Decrypt")
    if (this.denyDecrypt) return kmsError("AccessDeniedException")
    const key = this.keys.get(CiphertextBlob)
    if (!key || !isDeepStrictEqual(context, key.context)) return kmsError("InvalidCiphertextException")
    if (KeyId) {
      const resolved = this.kmsResolve(KeyId)
      if (!resolved) return kmsError("NotFoundException")
      if (resolved !== key.keyArn) return kmsError("IncorrectKeyException")
    }
    return { status: 200, body: { KeyId: key.keyArn, Plaintext: key.bytes.toString("base64"), EncryptionAlgorithm: "SYMMETRIC_DEFAULT" } }
  }

  async listen(t, service) {
    const server = createServer(async (req, res) => {
      try {
        const chunks = []
        for await (const chunk of req) chunks.push(chunk)
        const body = Buffer.concat(chunks)
        const { headers, method } = req
        const url = new URL(req.url, `http://${headers.host}`)
        assert.equal(headers.host, `127.0.0.1:${server.address().port}`)
        verify(service, method, url, headers, body)
        const target = headers["x-amz-target"]
        if (service === "kms") {
          assert.equal(method, "POST")
          assert.equal(url.pathname, "/")
          assert.match(headers["content-type"], /^application\/x-amz-json-1\.1\b/)
        }
        if (this.delay) await new Promise(resolve => setTimeout(resolve, this.delay))
        const result = service === "s3" ? this.s3(method, url, headers, body) : this.kms(target, JSON.parse(body))
        const response = method === "HEAD" ? "" : service === "s3" ? result.body ?? "" : result.body === null ? "" : JSON.stringify(result.body)
        this.calls.push({ service, method, url, headers, body, target, status: result.status, responseBytes: Buffer.byteLength(response) })
        if (result.etag) res.setHeader("ETag", result.etag)
        res.setHeader("Content-Type", service === "s3" ? "application/xml" : "application/x-amz-json-1.1")
        res.writeHead(result.status)
        res.end(response)
      } catch (err) {
        this.errors.push(err)
        res.writeHead(403).end()
      }
    })
    server.listen(0, "127.0.0.1")
    await once(server, "listening")
    t.after(() => new Promise(resolve => {
      server.close(resolve)
      server.closeAllConnections()
    }))
    return `http://127.0.0.1:${server.address().port}`
  }
}

const binary = process.env.THERMITE_BIN
  ? resolve(process.env.THERMITE_BIN)
  : fileURLToPath(new URL("../out/thermite", import.meta.url))
export const backend = `s3://${bucket}/prefix?region=us-east-1&kms=alias/thermite`
export const source = `const random = thermite.plugin("thermite:random", {})
return { id: random.Id("id", { byteLength: 12 }).hex, token: thermite.secret("token") }
`
export const dev = ["--stage", "dev"]
export const value = "thermite-test-synthetic-apple"
export const other = "thermite-test-synthetic-pear"

export async function fixture(t, local = false, url = backend) {
  const root = mkdtempSync(join(homedir(), ".thermite-test-backend-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const fake = new Backend()
  const env = {
    ...credentials, PATH: process.env.PATH, AWS_EC2_METADATA_DISABLED: "true",
    THERMITE_S3_ENDPOINT: await fake.listen(t, "s3"),
    THERMITE_KMS_ENDPOINT: await fake.listen(t, "kms"),
  }
  const projects = new Set()
  function clean(data, location) {
    const bytes = Buffer.from(data)
    for (const item of [value, other, ...Object.values(credentials), ...Array.from(fake.keys.values(), k => k.bytes)]) {
      const needle = Buffer.from(item)
      for (const encoded of [needle, needle.toString("hex"), needle.toString("base64").replace(/=+$/, ""), needle.toString("base64url")]) {
        assert.ok(!bytes.includes(encoded), `plaintext material in ${location}`)
      }
    }
  }

  function checkout(from) {
    const home = mkdtempSync(join(root, "home-"))
    const cwd = join(home, "shop")
    mkdirSync(cwd)
    const write = (name, text) => writeFileSync(join(cwd, name), text)
    for (const dir of ["app", "db"]) mkdirSync(join(cwd, dir))
    if (from) {
      for (const name of ["thermite.lock", "thermite.js", "app/thermite.js", "db/thermite.js"]) {
        copyFileSync(join(from.cwd, name), join(cwd, name))
      }
    }
    async function run(args, input = "", expected = 0) {
      const start = fake.calls.length
      const { error, stdout, stderr } = await new Promise(resolve => {
        const child = execFile(binary, [...args, "--json"], {
          cwd, env: { ...env, HOME: home, TMPDIR: home }, timeout: 30_000, maxBuffer: 16 << 20,
        }, (error, stdout, stderr) => resolve({ error, stdout, stderr }))
        if (input) child.stdin.end(input)
        else child.stdin.end()
      })
      if (fake.errors.length) throw fake.errors[0]
      clean(stdout + stderr, "CLI output")
      for (const call of fake.calls.slice(start)) {
        clean(call.body, call.service)
        clean(call.url.href, "request URL")
        if (call.service === "s3") {
          const isBucketOp = decodeURIComponent(call.url.pathname) === `/${bucket}/` && (call.method === "HEAD" || call.method === "PUT")
          if (!isBucketOp) {
            const path = decodeURIComponent(call.url.pathname).slice(`/${bucket}/`.length) || call.url.searchParams.get("prefix")
            assert.ok([...projects].some(id => path?.startsWith(`prefix/${id}/`)), `bad S3 path: ${path}`)
          }
        }
      }
      for (const entry of readdirSync(home, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue
        const name = join(entry.parentPath, entry.name)
        if (!local) assert.doesNotMatch(name, /\/\.thermite\/(?:key|secrets\.json)$/)
        clean(readFileSync(name), name)
      }
      assert.equal(error?.code ?? 0, expected, `${args.join(" ")}: ${error?.message ?? ""}\n${stdout}${stderr}`)
      assert.equal(stderr, "")
      const result = JSON.parse(stdout.slice(stdout.lastIndexOf("\n{") + 1))
      if (!expected && args[0] === "lock" && result.project?.id) projects.add(result.project.id)
      if (expected) {
        assert.match(result.diagnostics[0].code, /^E_/)
        assert.match(result.diagnostics[0].fix, /\S/)
      } else if (["apply", "destroy"].includes(args[0])) {
        assert.equal(result.outcome, "converged")
        assert.deepEqual(result.failed, [])
      }
      return result
    }
    const cmd = (...args) => run(args)
    async function init() {
      const { project } = await cmd("init")
      projects.add(project.id)
      for (const dir of ["", "db/", "app/"]) write(dir + "thermite.js", source)
      await cmd("lock")
      if (!local) {
        await cmd("backend", "set", url)
        assert.equal(JSON.parse(readFileSync(join(cwd, "thermite.lock"))).backend, url)
      }
      return project.id
    }
    const set = async (text, ...flags) => {
      const { fingerprint } = await run(["secret", "set", "token", ...flags], text + "\n")
      assert.match(fingerprint, /^fp:/)
      return fingerprint
    }
    return { cwd, home, cache: join(home, ".cache/thermite"), write, cmd, run, init, set }
  }
  return { fake, checkout }
}
