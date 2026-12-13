// The command plugin's driver: a command that runs as part of a deploy. It runs when its resource is created and
// again whenever a prop changes ("triggers" exists to force that), never on a deploy that changes nothing, and
// never during a plan.
//
// A command a crash interrupted runs again on the next apply (D28): nobody knows whether it ran. So a command has
// to be safe to run twice.

// A failure the type declares: an error with a tag.
function typed(tag, message) {
  return Object.assign(new Error(message), { tag })
}

// The last lines of what a command printed: what an agent reads to find out why it failed.
function tail(text, lines = 20) {
  return text.trimEnd().split("\n").slice(-lines).join("\n")
}

// What a command printed without the newlines at its end, as a shell's $(...) gives it.
function printed(text) {
  return text.replace(/\n+$/, "")
}

// The child's environment: PATH, so its program can be found, the variables of this machine that "inherit" names,
// and what "env" declares. Nothing else is passed on: no credential of this machine reaches a command unless the
// program says so.
function environmentOf(props) {
  const environment = {}
  for (const name of ["PATH", ...(props.inherit ?? [])]) {
    const value = env.get(name)
    if (value !== undefined) environment[name] = value
  }
  return { ...environment, ...(props.env ?? {}) }
}

async function run(argv, props) {
  let ran
  try {
    ran = await process.exec(argv, { cwd: props.cwd, env: environmentOf(props), stdin: props.stdin })
  } catch (error) {
    if (error.code === "ENOENT") {
      const where = props.cwd === undefined ? "" : ", or no directory " + props.cwd + " to run it in"
      throw typed("command.NotFound", "there is no program " + argv[0] + where)
    }
    if (error.name === "TimeoutError") throw typed("command.TimedOut", argv.join(" ") + " ran past its timeout and was stopped")
    throw error
  }
  if (ran.code !== 0) {
    const how = ran.code === null ? "was ended by signal " + ran.signal : "exited with " + ran.code
    const said = tail(ran.stderr) || tail(ran.stdout)
    throw typed("command.Failed", argv.join(" ") + " " + how + (said === "" ? "" : ":\n" + said))
  }
  return ran
}

export async function apply({ props }) {
  const ran = await run(props.run, props)
  return { outputs: { exitCode: ran.code, stdout: printed(ran.stdout), stderr: printed(ran.stderr) } }
}

// A command leaves nothing the engine could read back: what the row holds is what there is. Without a row, for an
// adoption, there is nothing to take over.
export async function read({ row }) {
  if (row === undefined) return null
  return { props: row.inputs, outputs: row.outputs }
}

// Deleting a command runs its "destroy" command, when it has one.
export async function destroy({ row }) {
  const props = row.inputs
  if (Array.isArray(props.destroy) && props.destroy.length > 0) await run(props.destroy, props)
}
