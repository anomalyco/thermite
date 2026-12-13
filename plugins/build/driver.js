// The build plugin's driver: a build that runs on this machine as part of a deploy. It runs in apply and never in
// a plan, when its resource is created and again whenever what it is made from changes: its command, its
// environment, the inputs the program names. One "thermite apply" builds and deploys.
//
// A build has a key, a digest of all that, which plan() knows before anything runs. Beside its output the driver
// keeps a note of the key that made it and of the output's content hash. A build whose key is the note's, and whose
// output is still what that build made, is not run again: another stage with the same inputs, or an apply after a
// crash. What a build makes is its output's content hash, which what is deployed from it takes as a prop.

import { keyOf, pathOf } from "./lib/key.js"

// The note beside an output: "<output>.thermite-build.json".
const NOTE = ".thermite-build.json"

// A failure the type declares: an error with a tag.
function typed(tag, message) {
  return Object.assign(new Error(message), { tag })
}

// The last lines of what a build printed: what an agent reads to find out why it failed.
function tail(text, lines = 30) {
  return text.trimEnd().split("\n").slice(-lines).join("\n")
}

// The child's environment: PATH, so its program can be found, the variables of this machine that "inherit" names,
// and what "env" declares. Nothing else is passed on.
function environmentOf(props) {
  const environment = {}
  for (const name of ["PATH", ...(props.inherit ?? [])]) {
    const value = env.get(name)
    if (value !== undefined) environment[name] = value
  }
  return { ...environment, ...(props.env ?? {}) }
}

async function run(props) {
  const argv = props.command
  let ran
  try {
    ran = await process.exec(argv, { cwd: props.cwd, env: environmentOf(props), timeoutMs: props.timeoutMs })
  } catch (error) {
    if (error.code === "ENOENT") {
      const where = props.cwd === undefined ? "" : ", or no directory " + props.cwd + " to run it in"
      throw typed("build.NotFound", "there is no program " + argv[0] + where)
    }
    if (error.name === "TimeoutError") throw typed("build.TimedOut", argv.join(" ") + " ran past its timeout and was stopped")
    throw error
  }
  if (ran.code !== 0) {
    const how = ran.code === null ? "was ended by signal " + ran.signal : "exited with " + ran.code
    const said = tail(ran.stderr) || tail(ran.stdout)
    throw typed("build.Failed", argv.join(" ") + " " + how + (said === "" ? "" : ":\n" + said))
  }
}

const hex = (buffer) => [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("")
const digest = async (bytes) => hex(await crypto.subtle.digest("SHA-256", bytes))

// The content hash of a file, or of a directory: every file's path and digest, in the order of the paths. Null
// when nothing is there.
async function hashOf(path) {
  const found = await fs.stat(path)
  if (found === null) return null
  if (found.type !== "directory") return "sha256:" + (await digest(await fs.read(path)))
  const lines = []
  const walk = async (folder, prefix) => {
    for (const entry of await fs.list(folder)) {
      if (entry.type === "directory") await walk(folder + "/" + entry.name, prefix + entry.name + "/")
      else lines.push(prefix + entry.name + "\0" + (await digest(await fs.read(folder + "/" + entry.name))) + "\n")
    }
  }
  await walk(path, "")
  return "sha256:" + (await digest(new TextEncoder().encode(lines.join(""))))
}

// The note an earlier build left beside the output, or null.
async function noted(path) {
  if ((await fs.stat(path + NOTE)) === null) return null
  try {
    return JSON.parse(await fs.read(path + NOTE, "utf8"))
  } catch (error) {
    return null
  }
}

// "planned" is what plan() said is known: the key, which only plan() can make when the environment holds a secret.
export async function apply({ props, planned }) {
  const key = (planned ?? {}).key ?? keyOf(props)
  const path = pathOf(props)
  const before = await noted(path)
  if (before !== null && before.key === key && before.hash === (await hashOf(path))) {
    return { outputs: { key, path, hash: before.hash } }
  }
  await run(props)
  const hash = await hashOf(path)
  if (hash === null) throw typed("build.NoOutput", props.command.join(" ") + " ran, and there is no " + path + ": output is the path of what the build makes, from its cwd")
  await fs.write(path + NOTE, JSON.stringify({ key, hash }) + "\n")
  return { outputs: { key, path, hash } }
}

// What is live of a build is its output: a refresh finds one that was changed or removed, and the next deploy
// builds it again. Without a row, for an adoption, there is no build to take over: a build is what ran.
export async function read({ row }) {
  if (row === undefined) return null
  return { props: row.inputs, outputs: { ...row.outputs, hash: await hashOf(row.outputs.path) } }
}

// What a build made stays where it is. The note beside it goes.
export async function destroy({ row }) {
  if (typeof (row.outputs ?? {}).path === "string") await fs.remove(row.outputs.path + NOTE)
}
