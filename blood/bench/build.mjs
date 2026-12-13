import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

export const root = fileURLToPath(new URL("../../", import.meta.url))
export const out = join(root, "blood/out/bench")
export const sha = bytes => createHash("sha256").update(bytes).digest("hex")
export const hash = file => sha(readFileSync(file))
const read = (...args) => execFileSync(args[0], args.slice(1), { cwd: root, encoding: "utf8" }).trim()
export const revision = () => read("git", "rev-parse", "HEAD")
export const dirty = () => read("git", "status", "--porcelain")
export const profiling = process.argv.includes("--profile")
export const binary = join(out, profiling ? "thermite-symbols" : "thermite")
export const manifest = join(out, profiling ? "profile.json" : "build.json")

if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const before = revision()
  if (dirty()) throw Error("build from a clean checkout")
  mkdirSync(out, { recursive: true })
  const compiler = process.env.BLOOD || "blood"
  const command = [compiler, "build", "thermite.main", ...(profiling ? ["--symbols"] : []), "-o", binary]
  mkdirSync(join(homedir(), ".cache"), { recursive: true })
  execFileSync("flock", [join(homedir(), ".cache/thermite-retire.lock"), ...command], {
    cwd: join(root, "blood"), env: { ...process.env, TMPDIR: out }, stdio: "inherit",
  })
  if (before !== revision() || dirty()) throw Error("checkout changed while building")
  writeFileSync(manifest, JSON.stringify({
    revision: before, command, compiler: read(compiler, "--version"), sha256: hash(binary),
  }, null, 2))
}
