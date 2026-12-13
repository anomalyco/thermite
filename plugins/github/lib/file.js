// github.File: a file of a repository, written as a commit.

import { coded } from "./api.js"
import { declaredBy, plain } from "./shape.js"
import { held, home, homeOfRow } from "./held.js"

// The API takes and gives a file's content as base64 of its bytes.
function encode(text) {
  const bytes = new TextEncoder().encode(text)
  let binary = ""
  for (let at = 0; at < bytes.length; at += 8192) binary += String.fromCharCode(...bytes.slice(at, at + 8192))
  return btoa(binary)
}

function decode(base64) {
  const binary = atob(String(base64).replace(/\s/g, ""))
  const bytes = new Uint8Array(binary.length)
  for (let at = 0; at < binary.length; at++) bytes[at] = binary.charCodeAt(at)
  return new TextDecoder().decode(bytes)
}

const pathOf = (api, repo, path, branch) =>
  repo.at("/contents/" + path.split("/").map(api.segment).join("/") + (branch === undefined ? "" : "?ref=" + api.segment(branch)))

// The file as it is on a branch, or null. A directory at the path is not a file.
async function live(api, repo, path, branch) {
  const found = await api.request("GET", pathOf(api, repo, path, branch), { missing: true })
  return found === null || Array.isArray(found) || found.type !== "file" ? null : found
}

// A file's SHA is the one of its content: it changes when the content does.
const outputs = (repo, file) => ({ sha: file.sha, repositoryId: repo.id })

// Observe, then ensure (D23): a write names the version of the file it replaces, so one that changed in between
// is refused by GitHub and not overwritten.
async function apply(api, input) {
  const { op, props, recovering } = input
  const { path, branch } = props
  const repo = await home(api, input, "the file " + path)
  const there = await live(api, repo, path, branch)
  if (op === "update" && there === null) {
    throw coded("E_RESOURCE_GONE", "the file " + path + " of " + repo.name + " that this update expects no longer exists")
  }
  if (op === "create" && there !== null && !recovering) {
    throw coded(
      "E_OWNED",
      "the repository " + repo.name + " already has a file " + path + ", and this stack didn't write it",
      "adopt it with the option adopt: \"" + repo.name + "/" + path + "\", or write to another path",
    )
  }
  // A file that holds what the program declares is written already: a commit that changes nothing isn't made. So
  // a file whose repository was renamed is left as it is.
  if (there !== null && decode(there.content) === props.content) return { physical: repo.name + "/" + path, outputs: outputs(repo, there) }
  const written = await api.request("PUT", pathOf(api, repo, path), {
    json: {
      message: props.message ?? "thermite: write " + path,
      content: encode(props.content),
      ...(branch === undefined ? {} : { branch }),
      ...(there === null ? {} : { sha: there.sha }),
    },
  })
  return { physical: repo.name + "/" + path, outputs: outputs(repo, written.content) }
}

async function read(api, input) {
  const [named, path] = held(input.physical)
  const declared = declaredBy(input)
  const repo = await homeOfRow(api, input.row, input.physical)
  if (repo === null) return null
  const file = await live(api, repo, path, declared.branch)
  if (file === null) return null
  // The repository is the one the file is in, under the name the program has for it.
  const props = { repository: declared.repository ?? named, path, content: decode(file.content) }
  // The branch and the message are of the write, and nothing live says them.
  for (const prop of ["branch", "message"]) {
    if (declared[prop] !== undefined) props[prop] = declared[prop]
  }
  return { physical: input.physical, props, outputs: outputs(repo, file) }
}

// Deleting a file is a commit that removes it.
async function destroy(api, { physical, row }) {
  const path = held(physical)[1]
  const branch = plain(row) && plain(row.inputs) ? row.inputs.branch : undefined
  const repo = await homeOfRow(api, row, physical)
  if (repo === null) return
  const there = await live(api, repo, path, branch)
  if (there === null) return
  await api.request("DELETE", pathOf(api, repo, path), {
    json: { message: "thermite: remove " + path, sha: there.sha, ...(branch === undefined ? {} : { branch }) },
    missing: true,
  })
}

export const file = { apply, read, destroy }