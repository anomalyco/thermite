#!/usr/bin/env node
// node blood/scripts/fetch_cases.mjs
// Rebuild parity/cases/fetch.json using shop.json from the scaffold fixture.
// parity/server.mjs serves the repository archives, redirects and OpenAPI responses locally.
import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

const here = dirname(new URL(import.meta.url).pathname)
const C1 = "1".repeat(40)
const C2 = "2".repeat(40)
const DOTENV = "examples/plugin/plugins/dotenv"
const program = (source) =>
  `const dotenv = thermite.plugin("${source}", {})\nconst app = dotenv.File("app", { path: "out/app.env", values: { PORT: "8080" } })\nreturn { keys: app.keys }\n`
const pack = (under, extra = {}, comment, edit = false) => ({ pack: { from: DOTENV, under, extra, ...(comment ? { comment } : {}), ...(edit ? { edit: true } : {}) } })
// What GitHub serves for a ref: the repository's files under one folder, and the commit in the archive.
const repo = (name, commit, edit = false) => pack(`${name}-${commit}/dotenv/`, { [`${name}-${commit}/README.md`]: "other things" }, commit, edit)
// A pax record counts its own length.
const rec = (key, value) => {
  const body = ` ${key}=${value}\n`
  let length = body.length + 1
  while (String(length).length + body.length !== length) length = String(length).length + body.length
  return String(length) + body
}
const entries = (list, comment) => ({ entries: list, ...(comment ? { comment } : {}) })
const manifest = JSON.stringify({ name: "tiny" })

const cases = []
const base = { area: "fetch", fixture: "empty", env: { THERMITE_GITHUB_URL: "$SERVER" }, files: ["thermite.lock", ".cache/thermite/packs"] }
const add = (name, source, phases, more = {}) =>
  cases.push({ ...base, name, write: { "thermite.js": program(source) }, server: { phases }, args: ["lock", "--json"], ...more })

// ---- a folder of a repository, pinned to a commit and a content hash
const git = "github:acme/plugins//dotenv@v1"
const tag = (commit, edit) => ({ "/acme/plugins/tar.gz/v1": repo("plugins", commit, edit) })
const pinned = (commit, edit) => ({ [`/acme/plugins/tar.gz/${commit}`]: repo("plugins", commit, edit) })
const phases = [
  { ...tag(C1, false), ...pinned(C1, false) },
  { ...tag(C2, true), ...pinned(C1, false), ...pinned(C2, true) },
  { ...tag(C2, true), ...pinned(C1, true), ...pinned(C2, true) },
]
add("github folder at a ref", git, phases)
add("github pin stands while the tag moves", git, phases, { setup: [["lock", "--json"], { phase: 1 }] })
add("github pack fetched again at the pinned commit", git, phases, { setup: [["lock", "--json"], { rm: [".cache/thermite/packs"], phase: 1 }] })
add("github pinned commit gives other content", git, phases, { setup: [["lock", "--json"], { rm: [".cache/thermite/packs"], phase: 2 }] })
add("github update follows the tag", git, phases, { setup: [["lock", "--json"], { phase: 1 }], args: ["lock", "--json", "--update"] })
add("github update human", git, phases, { setup: [["lock", "--json"], { phase: 1 }], args: ["lock", "--update"] })
add("github lock human", git, phases, { args: ["lock"] })
add("github update with the packs gone", git, phases, { setup: [["lock", "--json"], { rm: [".cache/thermite/packs"], phase: 1 }], args: ["lock", "--json", "--update"] })
add("github a pack somebody edited is fetched again", git, phases, { setup: [["lock", "--json"], { phase: 1 }], write: { "thermite.js": program(git), ".cache/thermite/packs/x": "" } })

// ---- a private repository: the token of the environment, no subdir, no ref
add("github private repository with a token", "github:acme/private", [{ "/acme/private/tar.gz/HEAD": pack(`private-${C1}/`, {}, C1) }], { env: { THERMITE_GITHUB_URL: "$SERVER", GITHUB_TOKEN: "ghp_test" } })
add("github token of gh", "github:acme/private", [{ "/acme/private/tar.gz/HEAD": pack(`private-${C1}/`, {}, C1) }], { env: { THERMITE_GITHUB_URL: "$SERVER", GH_TOKEN: "gho_test" } })
add("github empty token is none", "github:acme/private", [{ "/acme/private/tar.gz/HEAD": pack(`private-${C1}/`, {}, C1) }], { env: { THERMITE_GITHUB_URL: "$SERVER", GITHUB_TOKEN: "", GH_TOKEN: "gho_second" } })
add("github server with a trailing slash", "github:acme/private", [{ "/acme/private/tar.gz/HEAD": pack(`private-${C1}/`, {}, C1) }], { env: { THERMITE_GITHUB_URL: "$SERVER//" } })
add("github ref that is a commit", "github:acme/plugins//dotenv@" + C1, [{ [`/acme/plugins/tar.gz/${C1}`]: pack(`plugins-x/dotenv/`, {}) }])
add("github comment that is not a commit", "github:acme/plugins//dotenv@v1", [{ "/acme/plugins/tar.gz/v1": pack("plugins-x/dotenv/", {}, "not a commit") }])
add("github ref with a slash", "github:acme/plugins//dotenv@release/1", [{ "/acme/plugins/tar.gz/release/1": repo("plugins", C1) }])
add("github default branch", "github:acme/plugins//dotenv", [{ "/acme/plugins/tar.gz/HEAD": repo("plugins", C1) }])

// ---- an archive at a URL: a release tarball under one folder, and an archive of several plugins by folder
const release = { "/releases/dotenv-1.0.tgz": pack("dotenv-1.0/"), "/releases/all.tar.gz": pack("plugins/dotenv/") }
add("url release tarball", "$SERVER/releases/dotenv-1.0.tgz", [release])
add("url folder of an archive", "$SERVER/releases/all.tar.gz//plugins/dotenv", [release])
add("url archive that is the plugin itself", "$SERVER/releases/bare.tgz", [{ "/releases/bare.tgz": pack("") }])
add("url pin stands, pack gone, content the same", "$SERVER/releases/dotenv-1.0.tgz", [release], { setup: [["lock", "--json"], { rm: [".cache/thermite/packs"] }] })
add("url pin stands, pack gone, content changed", "$SERVER/releases/dotenv-1.0.tgz", [release, { "/releases/dotenv-1.0.tgz": pack("dotenv-1.0/", {}, undefined, true) }], { setup: [["lock", "--json"], { rm: [".cache/thermite/packs"], phase: 1 }] })
add("url update takes the new content", "$SERVER/releases/dotenv-1.0.tgz", [release, { "/releases/dotenv-1.0.tgz": pack("dotenv-1.0/", {}, undefined, true) }], { setup: [["lock", "--json"], { phase: 1 }], args: ["lock", "--json", "--update"] })
add("url redirected", "$SERVER/moved.tgz", [{ "/moved.tgz": { redirect: "/releases/dotenv-1.0.tgz" }, ...release }])
add("url redirected twice", "$SERVER/moved.tgz", [{ "/moved.tgz": { redirect: "/again.tgz" }, "/again.tgz": { redirect: "/releases/dotenv-1.0.tgz" }, ...release }])
for (const status of [301, 303, 307, 308]) add("url redirected with " + status, "$SERVER/moved.tgz", [{ "/moved.tgz": { redirect: "/releases/dotenv-1.0.tgz", status }, ...release }])
add("github redirected to another origin loses the token", "github:acme/private", [{ "/acme/private/tar.gz/HEAD": { redirect: "$LOCALHOST/elsewhere.tgz" }, "/elsewhere.tgz": pack(`private-${C1}/`, {}, C1) }], { env: { THERMITE_GITHUB_URL: "$SERVER", GITHUB_TOKEN: "ghp_test" } })
add("github redirected within the origin keeps the token", "github:acme/private", [{ "/acme/private/tar.gz/HEAD": { redirect: "/elsewhere.tgz" }, "/elsewhere.tgz": pack(`private-${C1}/`, {}, C1) }], { env: { THERMITE_GITHUB_URL: "$SERVER", GITHUB_TOKEN: "ghp_test" } })
add("url redirects without end", "$SERVER/r/0", [Object.fromEntries(Array.from({ length: 30 }, (_, i) => ["/r/" + i, { redirect: "/r/" + (i + 1) }]))])
add("url redirected twenty times", "$SERVER/r/0", [{ ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => ["/r/" + i, { redirect: "/r/" + (i + 1) }])), "/r/20": pack("dotenv-1.0/") }])
add("url redirected twenty-one times", "$SERVER/r/0", [{ ...Object.fromEntries(Array.from({ length: 21 }, (_, i) => ["/r/" + i, { redirect: "/r/" + (i + 1) }])), "/r/21": pack("dotenv-1.0/") }])
add("url redirect to a plain http server that is not local", "$SERVER/moved.tgz", [{ "/moved.tgz": { redirect: "http://example.com/x.tgz" } }])
add("url redirect to nowhere", "$SERVER/moved.tgz", [{ "/moved.tgz": { redirect: "/nowhere.tgz" } }])
add("url subdir that isn't in the wrapped folder either", "$SERVER/releases/all.tar.gz//nowhere", [release])
add("url subdir with a trailing slash", "$SERVER/releases/all.tar.gz//plugins/dotenv/", [release])
add("url with a port and a query", "$SERVER/releases/dotenv-1.0.tgz?token=abc", [{ "/releases/dotenv-1.0.tgz?token=abc": pack("dotenv-1.0/") }])

// ---- what a lock does with several sources, and how it reports a failure
const two = (a, b) => `const a = thermite.plugin("${a}", {})\nconst b = thermite.plugin("${b}", {})\n`
const bothServed = [{ ...tag(C1, false), "/releases/dotenv-1.0.tgz": pack("dotenv-1.0/") }]
add("two sources, one fetched and one not there", "x", bothServed, { write: { "thermite.js": two("github:acme/plugins//dotenv@v1", "$SERVER/nothing.tgz") } })
add("two sources, both fetched", "x", bothServed, { write: { "thermite.js": two("github:acme/plugins//dotenv@v1", "$SERVER/releases/dotenv-1.0.tgz") } })
add("a failing source leaves the lock as it was", "x", bothServed, { setup: [["lock", "--json"]], write: { "thermite.js": two("github:acme/plugins//dotenv@v1", "$SERVER/nothing.tgz") }, args: ["lock", "--json"] })
add("a source named by two files is fetched once", "x", bothServed, { write: { "thermite.js": program(git), "other/thermite.js": program(git) } })
add("a source named by a program in a folder", "x", bothServed, { write: { "thermite.js": program(git), "services/api/thermite.js": program("$SERVER/releases/dotenv-1.0.tgz") } })
add("github not there, human", "github:acme/missing//x@main", [{}], { args: ["lock"] })
add("a plugin that isn't one, human", "github:acme/empty", [{ "/acme/empty/tar.gz/HEAD": entries([{ name: "empty-1/README.md", text: "x" }]) }], { args: ["lock"] })
add("a url over plain http, human", "http://example.com/plugin.tgz", [{}], { args: ["lock"] })
add("a server that answers 500, human", "github:acme/odd", [{ "/acme/odd/tar.gz/HEAD": { status: 500, raw: "oops" } }], { args: ["lock"] })
add("update of a source that is not there", "github:acme/missing//x@main", [{}], { args: ["lock", "--update", "--json"] })

// ---- a registry name is a folder of thermite's repository at the version's tag
add("registry name at a version", "thermite:dotenv@1.2.3", [{ "/anomalyco/thermite/tar.gz/v1.2.3": pack(`thermite-${C1}/plugins/dotenv/`, {}, C1) }])
add("registry version that isn't there", "thermite:dotenv@9.9.9", [{}])
add("registry name with no version", "thermite:dotenv", [{}])
add("registry shipped plugin at another version", "thermite:random@9.9.9", [{}])
add("registry shipped plugin", "thermite:random@0.0.0", [{}])

// ---- what can't be fetched, or is not a plugin
add("github repository that is not there", "github:acme/missing//x@main", [{}])
add("github folder that is not there", "github:acme/plugins//nowhere@v1", [{ "/acme/plugins/tar.gz/v1": repo("plugins", C1) }])
add("github folder that is not there, 404", "github:acme/plugins//nowhere@v1", [{}])
add("github archive that holds no plugin", "github:acme/empty", [{ "/acme/empty/tar.gz/HEAD": entries([{ name: "empty-1/README.md", text: "x" }]) }])
add("github archive that holds no folder", "github:acme/empty//src", [{ "/acme/empty/tar.gz/HEAD": entries([{ name: "empty-1/README.md", text: "x" }]) }])
add("github archive that holds nothing", "github:acme/empty", [{ "/acme/empty/tar.gz/HEAD": entries([]) }])
add("github archive with a manifest that isn't one", "github:acme/odd", [{ "/acme/odd/tar.gz/HEAD": entries([{ name: "odd-1/manifest.json", text: "not json" }]) }])
add("github archive with a manifest and no driver", "github:acme/odd", [{ "/acme/odd/tar.gz/HEAD": entries([{ name: "odd-1/manifest.json", text: manifest }]) }])
add("github server answers 500", "github:acme/odd", [{ "/acme/odd/tar.gz/HEAD": { status: 500, raw: "oops" } }])
add("github server answers 403", "github:acme/odd", [{ "/acme/odd/tar.gz/HEAD": { status: 403, raw: "no" } }])
add("github server answers 401", "github:acme/odd", [{ "/acme/odd/tar.gz/HEAD": { status: 401, raw: "no" } }])
add("github server answers 204", "github:acme/odd", [{ "/acme/odd/tar.gz/HEAD": { status: 204, raw: "" } }])
add("url that is 404", "$SERVER/nothing.tgz", [{}])
add("url plain http that is not local", "http://example.com/plugin.tgz", [{}])
add("url plain http on another port of a local name", "http://localhost.example.com/plugin.tgz", [{}])
add("url plain http on a name that starts local", "http://127.0.0.10/plugin.tgz", [{}])
add("url nothing is listening", "http://127.0.0.1:1/plugin.tgz", [{}])
add("a bare name", "dotenv", [{ "/anomalyco/thermite/tar.gz/HEAD": pack(`thermite-${C1}/plugins/dotenv/`, {}, C1) }])
add("a folder that is not there", "./plugins/missing", [{}])

// ---- what a tar file can hold
const tar = (list, comment) => [{ "/a.tgz": entries(list, comment) }]
const file = (name, text = "x", type = "0") => ({ name, text, type })
const ok = [file("m/manifest.json", manifest), file("m/driver.js", "")]
add("archive that is not gzip", "$SERVER/a.tgz", [{ "/a.tgz": { raw: "this is not an archive" } }])
add("archive that is empty", "$SERVER/a.tgz", [{ "/a.tgz": { raw: "" } }])
add("archive cut in the gzip", "$SERVER/a.tgz", [{ "/a.tgz": { ...entries(ok), cut: 40 } }])
add("archive cut in the header", "$SERVER/a.tgz", [{ "/a.tgz": { ...entries(ok), cut: 30 } }])
for (const cut of [1, 5, 9, 10, 11, 12]) add("archive cut at byte " + cut, "$SERVER/a.tgz", [{ "/a.tgz": { ...entries(ok), cut } }])
for (const cutEnd of [1, 4, 7, 8, 9]) add("archive with its last " + cutEnd + " bytes gone", "$SERVER/a.tgz", [{ "/a.tgz": { ...entries(ok), cutEnd } }])
for (const flip of [0, 1, 2, 3, 9, 14, 20, -8, -5, -1]) add("archive with byte " + (flip < 0 ? -flip + " from the end" : flip) + " inverted", "$SERVER/a.tgz", [{ "/a.tgz": { ...entries(ok), flip } }])
for (const [name, gz] of Object.entries({ "with a file name": { name: "a.tar" }, "with an extra field": { extra: true }, "with a comment": { comment: "made by hand" }, "with every field": { name: "a.tar", extra: true, comment: "c", hcrc: "ok" }, "with a header checksum": { hcrc: "ok" }, "with a header checksum that is wrong": { hcrc: "bad" }, "with a reserved flag": { flags: 32 }, "with a text flag": { flags: 1 }, "with a method that is not deflate": { method: 7 }, "followed by garbage": { then: "garbage" }, "followed by zeros": { then: "zeros" }, "followed by another member": { then: "member" }, "with a file name and followed by garbage": { name: "a.tar", then: "garbage" } })) add("archive gzipped " + name, "$SERVER/a.tgz", [{ "/a.tgz": { ...entries(ok), gz } }])
add("archive sent in chunks", "$SERVER/a.tgz", [{ "/a.tgz": { ...entries(ok), transfer: "chunked" } }])
add("archive sent until the connection closes", "$SERVER/a.tgz", [{ "/a.tgz": { ...entries(ok), transfer: "close" } }])
add("archive of twenty megabytes", "$SERVER/a.tgz", tar([...ok, { name: "m/data.bin", random: 20000000 }]), { files: ["thermite.lock"] })
add("archive of twenty megabytes in chunks", "$SERVER/a.tgz", [{ "/a.tgz": { ...entries([...ok, { name: "m/data.bin", random: 20000000 }]), transfer: "chunked" } }], { files: ["thermite.lock"] })
add("archive of more than the largest download", "$SERVER/a.tgz", tar([...ok, { name: "m/data.bin", random: 67200000 }]))
add("archive that ends before its length", "$SERVER/a.tgz", [{ "/a.tgz": { ...entries(ok), short: 20 } }])
add("archive that ends before its length, none of it", "$SERVER/a.tgz", [{ "/a.tgz": { ...entries(ok), short: 0 } }])
add("archive cut near the end", "$SERVER/a.tgz", [{ "/a.tgz": { ...entries([file("m/manifest.json", "y".repeat(20000))]), cut: 150 } }])
add("archive with a path out of it", "$SERVER/a.tgz", tar([file("../outside")]))
add("archive with an absolute path", "$SERVER/a.tgz", tar([file("/etc/passwd")]))
add("archive with a dot dot in the middle", "$SERVER/a.tgz", tar([file("m/../../x")]))
add("archive with dots and doubled slashes", "$SERVER/a.tgz", tar([file("./m//manifest.json", manifest), file("m/./driver.js", "")]))
add("archive with directories and links passed over", "$SERVER/a.tgz", tar([file("m/", "", "5"), file("m/manifest.json", manifest), file("m/link", "", "2"), file("m/hard", "", "1"), file("m/dev", "", "3"), file("m/driver.js", "")]))
add("archive with a pax path", "$SERVER/a.tgz", tar([file("PaxHeader", rec("path", "m/long/manifest.json"), "x"), file("short", manifest), file("m/long/driver.js", "")]))
add("archive with a gnu long name", "$SERVER/a.tgz", tar([file("././@LongLink", "m/gnu/manifest.json\u0000", "L"), file("short", manifest), file("m/gnu/driver.js", "")]))
add("archive with a pax header that names a path out", "$SERVER/a.tgz", tar([file("PaxHeader", rec("path", "../outside.js"), "x"), file("short", "x")]))
add("archive with a pax header that isn't whole", "$SERVER/a.tgz", tar([file("PaxHeader", "99 path=m/x\n", "x"), file("m/manifest.json", manifest), file("m/driver.js", "")]))
add("archive with a pax header before a directory", "$SERVER/a.tgz", tar([file("PaxHeader", rec("path", "pax/long.js"), "x"), file("dir/", "", "5"), file("m/manifest.json", manifest), file("m/driver.js", "")]))
add("archive with a global pax header and a comment", "github:acme/g//m", [{ "/acme/g/tar.gz/HEAD": entries([file("g-1/m/manifest.json", manifest), file("g-1/m/driver.js", "")], C2) }])
add("archive with a long path in the ustar prefix", "$SERVER/a.tgz", tar([file("m/manifest.json", manifest), file("m/driver.js", ""), file("m/" + "folder/".repeat(20) + "deep.js", "x")]))
add("archive with a size that is not a number", "$SERVER/a.tgz", [{ "/a.tgz": { ...entries(ok), corrupt: "size" } }])
add("archive of several plugins by folder", "$SERVER/a.tgz//one", tar([file("one/manifest.json", manifest), file("one/driver.js", ""), file("two/manifest.json", "{}")]))
add("archive wrapped in two folders", "$SERVER/a.tgz", tar([file("a/b/manifest.json", manifest), file("a/b/driver.js", "")]))
add("archive wrapped in a folder and a file at the top", "$SERVER/a.tgz", tar([file("a/manifest.json", manifest), file("a/driver.js", ""), file("README.md", "x")]))
add("archive that holds a manifest at the top and a folder", "$SERVER/a.tgz", tar([file("manifest.json", manifest), file("driver.js", ""), file("lib/a.js", "export const a = 1\n")]))
add("archive file in a folder named like the prefix", "github:acme/p//a/b", [{ "/acme/p/tar.gz/HEAD": entries([file("p-1/a/b/manifest.json", manifest), file("p-1/a/b/driver.js", ""), file("p-1/a/bc/x.js", "x")]) }])
add("archive plugin with every file kind", "$SERVER/a.tgz", tar([file("m/manifest.json", manifest), file("m/driver.js", "export async function apply() {}\n"), file("m/plan.js", "export function plan() {}\n"), file("m/types.json", "{}"), file("m/lib/helper.js", "export const h = 1\n")]))

// ---- thermite plugin new --from <URL>
const shop = JSON.parse(readFileSync(join(here, "../parity/fixtures/scaffold.json"), "utf8")).files["shop.json"]
const described = (name, from, routes, more = {}) =>
  cases.push({ area: "fetch", name, fixture: "scaffold", server: { phases: [routes] }, args: ["plugin", "new", "shop", "--from", from, "--json"], files: ["plugins"], ...more })
described("plugin new from a URL", "$SERVER/shop.json", { "/shop.json": { raw: shop } })
described("plugin new from a URL, human", "$SERVER/shop.json", { "/shop.json": { raw: shop } }, { args: ["plugin", "new", "shop", "--from", "$SERVER/shop.json"] })
described("plugin new from a URL with only", "$SERVER/shop.json", { "/shop.json": { raw: shop } }, { args: ["plugin", "new", "shop", "--from", "$SERVER/shop.json", "--only", "/widgets", "--json"] })
described("plugin new from a redirect", "$SERVER/old.json", { "/old.json": { redirect: "/shop.json" }, "/shop.json": { raw: shop } })
described("plugin new from a URL that is 404", "$SERVER/nothing.json", {})
described("plugin new from a URL that is 500", "$SERVER/shop.json", { "/shop.json": { status: 500, raw: "oops" } })
described("plugin new from a URL that is not JSON", "$SERVER/shop.json", { "/shop.json": { raw: "<html>nope</html>" } })
described("plugin new from a URL that is empty", "$SERVER/shop.json", { "/shop.json": { raw: "" } })
described("plugin new from a URL that is not OpenAPI", "$SERVER/shop.json", { "/shop.json": { raw: "{}" } })
described("plugin new from a URL that is not UTF-8", "$SERVER/shop.json", { "/shop.json": { raw: "{\"a\": \"\u00e9\"}" } })
described("plugin new from a URL nothing is listening on", "http://127.0.0.1:1/shop.json", {})
described("plugin new from a URL when the plugin is there", "$SERVER/shop.json", { "/shop.json": { raw: shop } }, { setup: [["plugin", "new", "shop", "--from", "shop.json"]] })

writeFileSync(join(here, "../parity/cases/fetch.json"), JSON.stringify(cases, null, 1) + "\n")
console.log(cases.length + " cases")
