// Restore the selected subpackages from the pinned source checkout.
// These are subpackages, with test-only dependencies and local changes. See vendor/*.patch.
//
// node blood/scripts/vendor.mjs --check                   offline, no other checkouts
// node blood/scripts/vendor.mjs --restore blood           restore missing locked packages
// node blood/scripts/vendor.mjs --verify                  reproduce both from local Git objects
// Checkouts default to ~/dev/projects/anomalyco/{blood,psychoscript}; set BLOOD_REPO or PSYCHOSCRIPT_REPO to override.
// node blood/scripts/vendor.mjs --update blood <rev> [checkout]
// node blood/scripts/vendor.mjs --update psychoscript <rev> [checkout]
//
// Fetch the desired commit into the checkout first. Updates replace the selected packages and
// its lock entries. Review the diff, run --verify and blood check, commit them together.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("../../", import.meta.url))
const pkg = join(root, "blood/pkg")
const assets = join(root, "blood/scripts/vendor")
const lockfile = join(root, "blood/vendor.lock.json")
const lock = JSON.parse(readFileSync(lockfile))
const sources = {
  blood: { html: "pkg/html", http: "pkg/http", schedule: "pkg/schedule", tls: "pkg/tls", "tls.io": "pkg/tls/io", xml: "pkg/xml", tar: "pkg/tar", zip: "pkg/zip" },
  psychoscript: { psychoscript: "blood/psychoscript", regex: "blood/pkg/regex" },
}

function files(dir) {
  if (!lstatSync(dir).isDirectory()) throw Error(`expected directory: ${dir}`)
  return readdirSync(dir).sort().flatMap(name => {
    const path = join(dir, name)
    const stat = lstatSync(path)
    if (stat.isDirectory()) return files(path).map(child => `${name}/${child}`)
    if (!stat.isFile()) throw Error(`expected regular file: ${path}`)
    return [name]
  })
}

// Bind the tree to the source, revision and notices as well as every path and byte.
function digest(dir, source, name, commit) {
  const hash = createHash("sha256")
  const add = (path, data) => hash.update(JSON.stringify([path, data.length])).update(data)
  hash.update(JSON.stringify([source, sources[source][name], commit]))
  add("LICENSE", readFileSync(join(assets, "LICENSE")))
  if (name === "regex") add("UNICODE-LICENSE.txt", readFileSync(join(assets, "UNICODE-LICENSE.txt")))
  for (const path of files(dir)) add(path, readFileSync(join(dir, path)))
  return hash.digest("hex")
}

function check(source, base) {
  const pin = lock[source]
  if (pin.repository !== `https://github.com/anomalyco/${source}` || !/^[a-f0-9]{40}$/.test(pin.commit)) {
    throw Error(`invalid ${source} pin in ${lockfile}`)
  }
  for (const name of Object.keys(sources[source])) {
    const actual = digest(join(base, name), source, name, pin.commit)
    if (actual !== pin.sha256[name]) {
      throw Error(`blood/pkg/${name} drift at ${pin.commit}: expected ${pin.sha256[name]}, got ${actual}. ` +
        `Review git status and restore the locked files or run vendor.mjs --update ${source} <rev>.`)
    }
    console.log(`ok ${name} ${pin.commit}`)
  }
}

function reproduce(source, stage, rev, checkout) {
  const repo = resolve(checkout ?? process.env[`${source.toUpperCase()}_REPO`] ?? join(homedir(), "dev/projects/anomalyco", source))
  const git = (...args) => execFileSync("git", ["-C", repo, ...args], { maxBuffer: 32 << 20 })
  const commit = git("rev-parse", "--verify", "--end-of-options", `${rev}^{commit}`).toString().trim()
  const blob = path => git("cat-file", "blob", `${commit}:${path}`)
  // Both projects ship the same MIT notice. Blood carries the Unicode data notice
  // for the tables in psychoscript's regex. Stop for review if either changes.
  function notice(path) {
    if (!blob(path).equals(readFileSync(join(assets, basename(path))))) {
      throw Error(`${source}@${commit}: review updated ${path} in blood/scripts/vendor/`)
    }
  }
  notice("LICENSE")
  if (source === "blood") notice("UNICODE-LICENSE.txt")

  for (const [name, from] of Object.entries(sources[source])) {
    const dir = join(root, stage, name)
    const needsHost = name === "psychoscript" && blob(`${from}/src/main.blood`).includes("tth_gen_hostile_js(")
    const entries = git("ls-tree", "-rz", commit, "--", `${from}/`).toString().split("\0").filter(Boolean)
    for (const entry of entries) {
      const [info, path] = entry.split("\t")
      if (!path.startsWith(`${from}/`) || !(info.startsWith("100644 blob ") || info.startsWith("100755 blob "))) {
        throw Error(`unexpected entry: ${entry}`)
      }
      const rel = path.slice(from.length + 1)
      if (rel.startsWith("/") || rel.split("/").includes("..")) throw Error(`unsafe entry path: ${entry}`)
      // Older main.blood calls tests_thermite_host's tth_gen_hostile_js in fuzz mode.
      if (/^(tests_.*|.*_tests|tests)\.blood$/.test(basename(rel))) {
        if (!needsHost || rel !== "src/tests_thermite_host.blood") continue
      }
      if (rel.startsWith("refusals/") || rel.startsWith("testdata/") || (source === "blood" && rel.startsWith("c/"))) continue
      if (source === "blood" && ((name === "http" && (rel.startsWith("h3/") || rel.startsWith("tls/"))) || (name === "tls" && rel.startsWith("io/")))) continue
      if (!info.startsWith("100644 blob ")) throw Error(`unexpected entry: ${entry}`)
      const dest = join(dir, rel)
      mkdirSync(dirname(dest), { recursive: true })
      let data = blob(path)
      if (source === "blood" && rel === "package.blood") {
        // Drop test-only batches, test_deps and unloaded refusals after stripping tests.
        data = data.toString()
          .replace(/    batches: \[[\s\S]*?\n    \]\n/, "")
          .replace(/    test_deps: \[[^\n]*\]\n/, "")
          .replace(/    test_deps: \[[\s\S]*?\n    \]\n/, "")
          .replace(/    unloaded: \[[^\n]*\]\n/, "")
      }
      writeFileSync(dest, data)
    }
    if (!lstatSync(join(dir, "package.blood")).isFile()) throw Error(`missing manifest: ${from}`)
    if (source === "psychoscript") {
      let template = readFileSync(join(assets, `${name}.md`), "utf8")
      if (name === "psychoscript" && !needsHost) {
        template = template.replace(/Left out:[\s\S]*?\n\n/, "Left out: the tests (`src/tests_*.blood`).\n\n")
      }
      writeFileSync(join(dir, "VENDORED.md"), template.replace("@COMMIT@", commit))
    }
  }
  const patch = readFileSync(join(assets, `${source}.patch`), "utf8")
  execFileSync("git", ["-c", "core.autocrlf=false", "apply", "--no-index", `--directory=${stage}`, "-"], { cwd: root, input: patch })
  return commit
}

function update(source, stage, commit) {
  const sha256 = {}
  for (const name of Object.keys(sources[source])) {
    sha256[name] = digest(join(root, stage, name), source, name, commit)
  }
  mkdirSync(pkg, { recursive: true })
  const names = Object.keys(sha256)
  // Also allow a pin updated by another checkout if its files already match exactly.
  const current = names.every(name =>
    existsSync(join(pkg, name)) && digest(join(pkg, name), source, name, commit) === sha256[name])
  const hadAll = names.every(name => existsSync(join(pkg, name)))
  if (!current && hadAll) check(source, pkg)
  const prevLock = existsSync(lockfile) ? readFileSync(lockfile) : null
  lock[source] = { repository: `https://github.com/anomalyco/${source}`, commit, sha256 }
  const next = join(root, stage, "vendor.lock.json")
  writeFileSync(next, JSON.stringify(lock, null, 2) + "\n")
  const moved = []
  let lockSwapped = false
  try {
    if (!current) {
      for (const name of names) {
        const dir = join(pkg, name)
        const backup = join(root, stage, `old-${name}`)
        const had = existsSync(dir)
        if (had) renameSync(dir, backup)
        moved.push({ dir, backup, had })
        renameSync(join(root, stage, name), dir)
      }
    }
    renameSync(next, lockfile)
    lockSwapped = true
    check(source, pkg)
  } catch (error) {
    if (lockSwapped && prevLock !== null) writeFileSync(lockfile, prevLock)
    for (const { dir, backup, had } of moved) {
      rmSync(dir, { recursive: true, force: true })
      if (had) renameSync(backup, dir)
    }
    throw error
  }
}

function main([mode = "--check", source, rev, checkout, ...extra]) {
  if (mode === "--check" && !source) {
    for (const key of Object.keys(sources)) check(key, pkg)
    return
  }
  const verify = mode === "--verify" && !source
  const restore = mode === "--restore" && Object.hasOwn(sources, source) && !rev
  if (!verify && !restore && !(mode === "--update" && Object.hasOwn(sources, source) && rev && !extra.length)) {
    throw Error("usage: vendor.mjs --check | --verify | --restore (blood|psychoscript) | --update (blood|psychoscript) <rev> [checkout]")
  }
  mkdirSync(join(root, "target"), { recursive: true })
  const stage = `target/${basename(mkdtempSync(join(root, "target/vendor-")))}`
  try {
    if (restore) {
      mkdirSync(pkg, { recursive: true })
      const names = Object.keys(sources[source])
      reproduce(source, stage, lock[source].commit)
      check(source, join(root, stage))
      for (const name of names) {
        if (!existsSync(join(pkg, name))) renameSync(join(root, stage, name), join(pkg, name))
      }
      check(source, pkg)
    } else if (verify) {
      for (const key of Object.keys(sources)) {
        check(key, pkg)
        reproduce(key, stage, lock[key].commit)
        check(key, join(root, stage))
      }
    } else {
      update(source, stage, reproduce(source, stage, rev, checkout))
    }
  } finally {
    rmSync(join(root, stage), { recursive: true, force: true })
  }
}

try {
  main(process.argv.slice(2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
