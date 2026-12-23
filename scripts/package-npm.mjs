// node scripts/package-npm.mjs VERSION <binary directory> <output tarball directory>
// Inputs are release builds named linux-x64, linux-arm64, darwin-arm64.
// Writes the 4 packed .tgz tarballs into <output tarball directory>.
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { execFileSync } from "node:child_process"

const root = fileURLToPath(new URL("../", import.meta.url))
const [version, source, output] = process.argv.slice(2)
if (!/^\d+\.\d+\.\d+(-dev-\d+)?$/.test(version) || !source || !output) {
  throw new Error("usage: node scripts/package-npm.mjs VERSION BIN_DIR OUT_DIR")
}
const platforms = ["linux-x64", "linux-arm64", "darwin-arm64"]
const hostTarget = `${process.platform}-${process.arch}`
if (platforms.includes(hostTarget)) {
  const cli = resolve(source, hostTarget)
  if (execFileSync(cli, ["--version"], { encoding: "utf8" }).trim() !== `thermite ${version}`) {
    throw new Error(`expected Thermite ${version} in ${cli}`)
  }
}

const outDir = resolve(output)
mkdirSync(outDir, { recursive: true })
const stage = mkdtempSync(join(tmpdir(), "thermite-npm-"))
try {
  const packages = {}
  const common = {
    version,
    license: "MIT",
    repository: { type: "git", url: "git+https://github.com/anomalyco/thermite.git" },
    publishConfig: { access: "public" },
  }
  function write(folder, metadata) {
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, "package.json"), JSON.stringify({ ...common, ...metadata }, null, 2) + "\n")
  }
  function pack(folder) {
    execFileSync("npm", ["pack", "--quiet", "--pack-destination", outDir], {
      cwd: folder,
      stdio: "inherit",
    })
  }

  for (const platform of platforms) {
    const [os, cpu] = platform.split("-")
    const name = `@anomaly/thermite-${platform}`
    const folder = join(stage, platform)
    const file = join(source, platform)
    const data = readFileSync(file)
    const elf = data.subarray(0, 4).equals(Buffer.from([127, 69, 76, 70]))
    const macho = data.readUInt32LE(0) === 0xfeedfacf
    const matches = os === "linux"
      ? elf && data.readUInt16LE(18) === (cpu === "x64" ? 62 : 183)
      : macho && data.readUInt32LE(4) === 0x0100000c
    if (!matches) throw new Error(`unexpected binary for ${platform}`)
    write(folder, { name, description: `Thermite CLI for ${platform}`, os: [os], cpu: [cpu] })
    copyFileSync(file, join(folder, "thermite"))
    chmodSync(join(folder, "thermite"), 0o755)
    copyFileSync(join(root, "LICENSE"), join(folder, "LICENSE"))
    copyFileSync(join(root, "THIRD_PARTY.md"), join(folder, "THIRD_PARTY.md"))
    for (const notice of ["LICENSE", "UNICODE-LICENSE.txt"]) {
      copyFileSync(join(root, "blood/scripts/vendor", notice), join(folder, notice === "LICENSE" ? "VENDOR-LICENSE" : notice))
    }
    pack(folder)
    packages[name] = version
  }

  const folder = join(stage, "thermite")
  write(folder, {
    name: "@anomaly/thermite",
    description: "Infrastructure as code for agents.",
    bin: { thermite: "bin/thermite" },
    optionalDependencies: packages,
  })
  mkdirSync(join(folder, "bin"))
  copyFileSync(join(root, "scripts/npm-bin.sh"), join(folder, "bin/thermite"))
  chmodSync(join(folder, "bin/thermite"), 0o755)
  copyFileSync(join(root, "LICENSE"), join(folder, "LICENSE"))
  copyFileSync(join(root, "README.md"), join(folder, "README.md"))
  pack(folder)
} finally {
  rmSync(stage, { recursive: true, force: true })
}
