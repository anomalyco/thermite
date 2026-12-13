// The file plugin's driver: a file on this machine as a resource. A relative path is relative to the stack's
// directory. The file's path is its physical ID, so a file that already exists is adopted by its path.

// What is on disk contradicts what the engine believes: an error with one of the engine's codes.
function coded(code, message, fix) {
  return Object.assign(new Error(message), { code, fix })
}

// A failure the type declares: an error with a tag.
function typed(tag, message) {
  return Object.assign(new Error(message), { tag })
}

// A failure of the file system as one of the type's errors. Anything else is a bug and stays one.
async function io(work) {
  try {
    return await work
  } catch (error) {
    if (error.code === "EACCES") throw typed("file.AccessDenied", error.message)
    if (error.code === "EISDIR" || error.code === "ENOTDIR") throw typed("file.NotAFile", error.message)
    if (typeof error.code === "string") throw typed("file.Failed", error.message)
    throw error
  }
}

// The file as it is now: null when nothing is there.
async function observe(path) {
  const stat = await io(fs.stat(path))
  if (stat === null) return null
  if (stat.type !== "file") throw typed("file.NotAFile", path + " is a " + stat.type + ", not a file")
  return { stat, content: await io(fs.read(path, "utf8")) }
}

const modeOf = (stat) => (stat.mode & 0o7777).toString(8).padStart(4, "0")

// Observe, then ensure (D23).
export async function apply({ op, props, recovering }) {
  const path = props.path
  const live = await observe(path)
  if (op === "update" && live === null) {
    throw coded("E_RESOURCE_GONE", "the file " + path + " that this update expects no longer exists")
  }
  // A file this stack didn't write is somebody's. Two are taken over: one an earlier run of this create wrote
  // before it stopped, and one that already holds exactly this content.
  if (op === "create" && live !== null && !recovering && live.content !== props.content) {
    throw coded(
      "E_OWNED",
      "a file already exists at " + path + " and this stack didn't write it",
      "adopt it with the option adopt: \"" + path + "\", or write to another path",
    )
  }
  const mode = props.mode === undefined ? undefined : parseInt(props.mode, 8)
  // The content may hold a secret handle: its bytes are put in as the file is written, never here.
  await io(fs.write(path, props.content, mode === undefined ? undefined : { mode }))
  return { physical: path, outputs: { path } }
}

// What is live, in the shape of the props. The engine doesn't compare content that holds a secret.
export async function read({ physical, row }) {
  const live = await observe(physical)
  if (live === null) return null
  const props = { path: physical, content: live.content }
  // A mode the program doesn't declare isn't managed. An adoption has no row yet and gets everything.
  const declared = row === undefined ? undefined : row.inputs.mode
  if (row === undefined) props.mode = modeOf(live.stat)
  // "644" and "0644" are one mode: what the program wrote stands when it is what the file has.
  else if (declared !== undefined) props.mode = parseInt(declared, 8) === (live.stat.mode & 0o7777) ? declared : modeOf(live.stat)
  return { physical, props, outputs: { path: physical } }
}

// Only a file is removed: a directory that came to be at the path isn't this resource.
export async function destroy({ physical }) {
  const stat = await io(fs.stat(physical))
  if (stat === null) return
  if (stat.type !== "file") throw typed("file.NotAFile", physical + " is a " + stat.type + ", not a file: it is left alone")
  await io(fs.remove(physical))
}

// file.getFile and file.findFile: a file's content, read at plan. find returns null when nothing is there, and
// for get the engine makes that an error.
async function file({ args }) {
  const live = await observe(args.path)
  if (live === null) return null
  return { path: args.path, content: live.content, size: live.stat.size }
}

export const getFile = file
export const findFile = file
