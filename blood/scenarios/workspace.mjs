import { spawn } from "node:child_process"
import { once } from "node:events"
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs"
import { createServer } from "node:http"
import { join } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { readLocal } from "../scripts/read-local.mjs"
import { call, load } from "../parity/fakecloud.mjs"

const timeout = 120_000

// A separate loopback endpoint per project. The driver handles {crash:true} itself.
export async function serve(file) {
  const errors = []
  const server = createServer(async (req, res) => {
    try {
      if (req.method !== "POST" || req.url !== "/call") throw new Error("unexpected fake request")
      const parts = []
      for await (const part of req) parts.push(part)
      const { operation, input, target } = JSON.parse(Buffer.concat(parts))
      const { reply, latency } = call(file, operation, input, target)
      if (latency) await delay(latency)
      const body = JSON.stringify(reply)
      res.writeHead(200, { "content-type": "application/json", "content-length": Buffer.byteLength(body), connection: "close" })
      res.end(body)
    } catch (error) {
      if (error.code !== "ECONNRESET") errors.push(`fake cloud: ${error.message}`)
      res.destroy()
    }
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  return { url: `http://127.0.0.1:${server.address().port}`, errors, close: () => server.close() }
}

function parse(stdout) {
  try {
    return { result: JSON.parse(stdout), events: [] }
  } catch {
    const events = []
    for (const line of stdout.split("\n")) {
      try { events.push(JSON.parse(line)) } catch { /* non-JSON output is still checked by includes/excludes */ }
    }
    return { result: events.pop() ?? null, events }
  }
}

// Drain both pipes immediately, including for background applies. A timeout must
// never look like a successful injected SIGKILL.
function start(bin, cwd, args, env, stdin) {
  const since = performance.now()
  const child = spawn(bin, args, { cwd, env, stdio: [stdin == null ? "ignore" : "pipe", "pipe", "pipe"] })
  let error
  let stdout = ""
  let stderr = ""
  child.stdout.setEncoding("utf8").on("data", text => stdout += text)
  child.stderr.setEncoding("utf8").on("data", text => stderr += text)
  child.on("error", err => error = err)
  if (child.stdin) {
    child.stdin.on("error", err => error = err)
    child.stdin.end(stdin)
  }
  const timer = setTimeout(() => {
    error = new Error(`thermite ${args[0]} timed out after ${timeout} ms`)
    child.kill("SIGKILL")
  }, timeout)
  const done = new Promise(resolve => child.on("close", (code, signal) => {
    clearTimeout(timer)
    const exit = signal ? "crash" : String(code)
    resolve({ exit, signal, stdout, stderr, error, millis: Math.floor(performance.now() - since) })
  }))
  return { child, done }
}

function remember(secrets, value) {
  if (typeof value === "string" && Buffer.byteLength(value) >= 8) secrets.add(value)
  if (value && typeof value === "object") for (const item of Object.values(value)) remember(secrets, item)
}

function scan(dir, secrets) {
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, item.name)
    if (item.isDirectory()) scan(path, secrets)
    else if (item.isFile()) {
      const bytes = readFileSync(path)
      for (const secret of secrets) if (bytes.includes(secret)) throw new Error(`${path} holds a secret value`)
    }
  }
}

export function counters(file) {
  const cloud = load(file)
  return {
    mutations: cloud.stats.mutations,
    effects: cloud.log.filter(item => item.kind === "effect").length,
    live: Object.values(cloud.resources).filter(item => item.state === "active").length,
  }
}

export function rows(root, step) {
  const stack = step.dir === "." ? "_root" : step.dir.replaceAll("/", "__")
  const path = join(".thermite/state", stack, step.stage + ".json")
  return existsSync(join(root, path)) ? Object.keys(readLocal(root, path).rows).length : 0
}

export function workspace(bin, root, scenario, file, url) {
  const trace = entry => appendFileSync(join(root, "trace.jsonl"), JSON.stringify(entry) + "\n")
  const stages = new Set()
  const plans = new Map()
  const background = new Map()
  const secrets = new Set()
  const path = { PATH: process.env.PATH ?? "", XDG_CACHE_HOME: join(root, ".cache") }
  let last, previous

  function collect() {
    const cloud = load(file)
    for (const item of Object.values(cloud.secrets)) remember(secrets, item.fields)
    for (const item of Object.values(cloud.resources)) remember(secrets, item.secrets)
  }

  async function command(step, run, detach = false) {
    const { dir, stage, name, args } = step
    const cwd = join(root, dir)
    const words = run.trim().split(/\s+/)
    const key = `${dir}@${stage}`
    let job
    if (step.join != null) {
      job = background.get(step.join)
      if (!job) throw new Error(`nothing is running in the background as ${step.join}`)
      background.delete(step.join)
    } else {
      if (["plan", "apply", "destroy", "refresh", "status", "abort"].includes(words[0]) && !stages.has(key)) {
        const made = await start(bin, cwd, ["stage", "new", stage, "--json"], path).done
        if (made.error) throw made.error
        const result = parse(made.stdout).result
        trace({ step: name, run: `stage new ${stage}`, dir, exit: Number(made.exit), result })
        if (made.exit !== "0" || !result) throw new Error(`stage new ${stage} failed: ${made.stdout}${made.stderr}`)
        stages.add(key)
      }
      if (run === "stage new") words.push(stage)
      else if (run !== "lock") words.push("--stage", stage)
      words.push("--json")
      for (const arg of args) {
        if (arg === "$plan") words.push(last ?? arg)
        else if (arg.startsWith("$plan:")) words.push(plans.get(arg.slice(6)) ?? arg)
        else words.push(arg)
      }
      const env = {
        ...path, FAKE_ACCOUNT: "111111111111", FAKE_CLOUD_URL: url, THERMITE_LOCK_LEASE_MS: "1500",
        ...scenario.env, ...step.env,
      }
      if (detach && background.has(name)) throw new Error(`already running ${name}`)
      job = start(bin, cwd, words, env, step.stdin)
      if (detach) {
        background.set(name, job)
        return
      }
    }
    const ran = await job.done
    if (ran.error) throw ran.error
    collect()
    for (const secret of secrets) {
      if (ran.stdout.includes(secret) || ran.stderr.includes(secret)) throw new Error("the command's output holds a secret value")
    }
    const store = join(root, ".thermite")
    if (secrets.size && existsSync(store)) scan(store, secrets)
    const { result, events } = parse(ran.stdout)
    trace({ step: name, run, args, exit: ran.exit, millis: ran.millis, result, events: events.length, stderr: ran.stderr })
    if (ran.signal && (ran.signal !== "SIGKILL" || step.expect?.exit !== "crash")) {
      throw new Error(`unexpected ${ran.signal}`)
    }
    if (typeof result?.plan === "string" && "changes" in result) {
      previous = last
      last = result.plan
      plans.set(name, last)
    }
    return { ...ran, result, events }
  }

  async function cleanup(problems) {
    for (const [name, job] of background) {
      job.child.kill("SIGKILL")
      await job.done
      problems.push(`the background step ${name} was never joined`)
    }
  }
  return { command, collect, cleanup, samePlan: () => last !== undefined && last === previous }
}
