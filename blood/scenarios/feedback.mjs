// API benchmark transcript. Only show the command and its output, never the grading rubric.
function fields(value, names) {
  return Object.fromEntries(names.split(" ").filter(key => value[key] != null).map(key => [key, value[key]]))
}

const tail = text => text.length > 3000 ? "…" + text.slice(-3000) : text
const each = (items, names) => (items ?? []).map(item => fields(item, names))

function condense({ result, stdout, stderr }) {
  if (!result || typeof result !== "object" || Array.isArray(result)) return { printed: tail(stdout), stderr: tail(stderr) }
  let out
  if ("changes" in result) {
    out = fields(result, "complete summary pinning outputs")
    out.changes = each(result.changes, "key actions at cause diff replace renamedFrom adopt deps options")
    out.cuts = (result.cuts ?? []).map(cut => ({
      ...fields(cut, "at kind why needs producers undetermined"),
      previews: each(cut.previews, "assume complete changes"),
    }))
  } else if ("outcome" in result) {
    out = fields(result, "outcome failed blocked next")
    out.applied = each(result.applied, "key actions")
  } else if ("drift" in result) {
    out = fields(result, "checked drift failed deferred unchecked wrote")
  } else out = { ...result }
  if (result.diagnostics != null) out.diagnostics = result.diagnostics
  if (stderr.trim()) out.stderr = stderr.length > 2000 ? "…" + stderr.slice(-2000) : stderr
  return out
}

export function entry(index, step, ran, notes = []) {
  const row = {
    step: index, name: step.name, run: step.run, dir: step.dir,
    exit: ran.exit, output: condense(ran),
  }
  if (step.use) row.use = step.use
  if (step.stage) row.stage = step.stage
  if (step.args.length) row.args = step.args
  if (notes.length) row.notes = notes
  return row
}
