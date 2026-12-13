#!/usr/bin/env node
// A server for the parity harness's fetch cases: what tests/fetch.rs serves from a thread of the test, served by a
// process of its own because the harness blocks while a binary runs.
//
//   node server.mjs <spec.json> <requests.log> <phase-file>
//
// The spec is { "phases": [ { "<path>": <answer>, ... }, ... ] }: the routes of each phase. The phase in force is the
// number in <phase-file> (0 when it is missing), read at every request, so a case can move a tag between two commands.
// An answer is one of
//   { "pack": { "from": "<folder of the repository>", "under": "<prefix>", "extra": { "<path>": "<text>" },
//               "comment": "<pax global comment>", "edit": true } }   a gzipped tar of a folder's files under a prefix
//                                                                      ("edit" adds the line tests/fetch.rs does)
//   { "entries": [ { "name": "..", "text": "..", "type": "0" } ], "comment": ".." }   a gzipped tar of what is listed
//   { "raw": "<text>", "status": 200 }                                  these bytes as they are
//   { "redirect": "<path or URL>", "status": 302 }                     a redirect ("$LOCALHOST" is this server by another name,
//                                                                      which is another origin)
//   { "transfer": "chunked" | "close" }  how the body is sent when it isn't by its length; an entry may be { "random": <n> } instead of text
//   { "drop": true }  the connection ends before any answer
//   { "short": <n> }  the whole length is promised and n bytes are sent, and the connection ends
//   { "cut": <n> }  beside pack or entries: only the first n bytes of the gzipped file
//   { "cutEnd": <n> }  the last n bytes of the gzipped file dropped; { "flip": <i> } byte i (from the end when negative) inverted
//   { "corrupt": "size" }  beside entries: the first entry's size is not a number
// Everything not routed is 404 "not found". Each request is logged as "<path> <authorization> <user-agent> <accept>".
import { createServer } from "node:http"
import { gzipSync, deflateRawSync, crc32 } from "node:zlib"
import { readFileSync, appendFileSync, existsSync, readdirSync, statSync } from "node:fs"
import { join, dirname, relative } from "node:path"

const [specPath, logPath, phasePath] = process.argv.slice(2)
const spec = JSON.parse(readFileSync(specPath, "utf8"))
const repo = join(dirname(new URL(import.meta.url).pathname), "../..")
const BLOCK = 512

// archive.rs's `pack`: ustar headers, a long path in the prefix and the name.
function header(name, size, kind) {
  const block = Buffer.alloc(BLOCK)
  let prefix = ""
  let short = name
  if (Buffer.byteLength(name) > 100) {
    const cut = name.slice(0, Math.min(name.length, 155)).lastIndexOf("/")
    if (cut >= 0) { prefix = name.slice(0, cut); short = name.slice(cut + 1) }
  }
  block.write(short.slice(0, 100), 0)
  block.write("0000644\0", 100)
  block.write("0000000\0", 108)
  block.write("0000000\0", 116)
  block.write(size.toString(8).padStart(11, "0") + "\0", 124)
  block.write("00000000000\0", 136)
  block.write("        ", 148)
  block.write(kind, 156)
  block.write("ustar\0", 257)
  block.write("00", 263)
  block.write(prefix, 345)
  let sum = 0
  for (const byte of block) sum += byte
  block.write(sum.toString(8).padStart(6, "0") + "\0 ", 148)
  return block
}

function tar(entries, comment) {
  const parts = []
  const entry = (name, data, kind) => {
    parts.push(header(name, data.length, kind), data)
    const pad = (BLOCK - (data.length % BLOCK)) % BLOCK
    if (pad) parts.push(Buffer.alloc(pad))
  }
  if (comment !== undefined) {
    // A pax record counts its own length.
    const body = " comment=" + comment + "\n"
    let length = body.length + 1
    while (String(length).length + body.length !== length) length = String(length).length + body.length
    entry("pax_global_header", Buffer.from(String(length) + body), "g")
  }
  for (const [name, data, kind] of entries) entry(name, data, kind)
  parts.push(Buffer.alloc(BLOCK * 2))
  return Buffer.concat(parts)
}

function walk(folder, base, out) {
  for (const name of readdirSync(folder).sort()) {
    const full = join(folder, name)
    if (statSync(full).isDirectory()) walk(full, base, out)
    else out.push([relative(base, full), readFileSync(full)])
  }
}

// A gzip member with the header fields a case asks for: { name, extra, comment: text, hcrc: "ok" | "bad", flags: <bits
// or'd in>, method: <number>, then: "garbage" | "zeros" | "member" }, what follows the member.
function gzipMember(file, o) {
  let flags = o.flags ?? 0
  const fields = []
  if (o.extra) { flags |= 4; const extra = Buffer.from("ab"); fields.push(Buffer.from([extra.length, 0]), extra) }
  if (o.name) { flags |= 8; fields.push(Buffer.from(o.name + "\0")) }
  if (o.comment) { flags |= 16; fields.push(Buffer.from(o.comment + "\0")) }
  if (o.hcrc) flags |= 2
  const head = Buffer.from([0x1f, 0x8b, o.method ?? 8, flags, 0, 0, 0, 0, 0, 3])
  let header = Buffer.concat([head, ...fields])
  if (o.hcrc) {
    const sum = crc32(header) & 0xffff
    const held = Buffer.alloc(2)
    held.writeUInt16LE(o.hcrc === "bad" ? sum ^ 1 : sum)
    header = Buffer.concat([header, held])
  }
  const trailer = Buffer.alloc(8)
  trailer.writeUInt32LE(crc32(file) >>> 0, 0)
  trailer.writeUInt32LE(file.length >>> 0, 4)
  const member = Buffer.concat([header, deflateRawSync(file), trailer])
  if (o.then === "garbage") return Buffer.concat([member, Buffer.from("trailing garbage")])
  if (o.then === "zeros") return Buffer.concat([member, Buffer.alloc(64)])
  if (o.then === "member") return Buffer.concat([member, gzipSync(Buffer.from("more"))])
  return member
}

// n bytes that don't compress, the same every time.
function noise(n) {
  const out = Buffer.alloc(n)
  let x = 0x9e3779b9
  for (let i = 0; i < n; i++) {
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0
    out[i] = x & 255
  }
  return out
}

function answer(a) {
  if (a.drop) return { status: 200, headers: {}, body: Buffer.from(""), drop: true }
  if (a.redirect !== undefined) return { status: a.status ?? 302, headers: { location: a.redirect.replace("$LOCALHOST", "http://localhost:" + server.address().port) }, body: Buffer.from("") }
  if (a.raw !== undefined) return { status: a.status ?? 200, headers: {}, body: Buffer.from(a.raw) }
  let entries = []
  if (a.pack) {
    const files = []
    walk(join(repo, a.pack.from), join(repo, a.pack.from), files)
    for (const [path, data] of files) {
      let bytes = data
      if (a.pack.edit && path.endsWith("driver.js")) bytes = Buffer.concat([data, Buffer.from("\n// a later commit\n")])
      entries.push([(a.pack.under ?? "") + path, bytes, "0"])
    }
    for (const [path, text] of Object.entries(a.pack.extra ?? {})) entries.push([(a.pack.under ?? "") + path, Buffer.from(text), "0"])
  } else {
    entries = (a.entries ?? []).map((e) => [e.name, e.random ? noise(e.random) : Buffer.from(e.text ?? ""), e.type ?? "0"])
  }
  const file = tar(entries, a.pack?.comment ?? a.comment)
  // "size": the first entry's size field is not octal.
  if (a.corrupt === "size") file.write("9999999z\0", 124)
  let body = a.gz ? gzipMember(file, a.gz) : gzipSync(file)
  if (a.cut !== undefined) body = body.subarray(0, a.cut)
  if (a.cutEnd !== undefined) body = body.subarray(0, body.length - a.cutEnd)
  if (a.flip !== undefined) body[a.flip < 0 ? body.length + a.flip : a.flip] ^= 0xff
  return { status: 200, headers: { "content-type": "application/gzip" }, body, transfer: a.transfer, short: a.short }
}

const server = createServer((req, res) => {
  const phase = existsSync(phasePath) ? Number(readFileSync(phasePath, "utf8").trim()) || 0 : 0
  appendFileSync(logPath, req.url + " " + (req.headers.authorization ?? "") + " " + (req.headers["user-agent"] ?? "") + " " + (req.headers.accept ?? "") + "\n")
  if (process.env.SERVER_HEADERS) appendFileSync(process.env.SERVER_HEADERS, JSON.stringify(req.headers) + "\n")
  const route = spec.phases[Math.min(phase, spec.phases.length - 1)][req.url]
  const got = route ? answer(route) : { status: 404, headers: {}, body: Buffer.from("not found") }
  // "drop": the connection ends before an answer.
  if (got.drop) { req.socket.destroy(); return }
  // "short": the length is the whole body's, and the connection ends after that many bytes of it.
  if (got.short !== undefined) {
    res.writeHead(got.status, { ...got.headers, "content-length": got.body.length, connection: "close" })
    res.write(got.body.subarray(0, got.short))
    setTimeout(() => req.socket.destroy(), 50)
    return
  }
  // "chunked": no length, in pieces of 1000 bytes. "close": no length and no chunks, the end of the body is the end of the connection.
  if (got.transfer) {
    if (got.transfer === "close") res.useChunkedEncodingByDefault = false
    res.writeHead(got.status, { ...got.headers, connection: "close" })
    for (let i = 0; i < got.body.length; i += 1000) res.write(got.body.subarray(i, i + 1000))
    res.end()
    return
  }
  res.writeHead(got.status, { ...got.headers, ...(got.status === 204 ? {} : { "content-length": got.body.length }), connection: "close" })
  res.end(got.body)
})
server.listen(0, "127.0.0.1", () => process.stdout.write("PORT " + server.address().port + "\n"))
