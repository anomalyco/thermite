// github.Repository: a repository of the instance's owner, and the reads of one.

import { coded, typed } from "./api.js"
import { declaredBy, equal, plain, sameItems } from "./shape.js"

// The wire name of every prop that is a setting of a repository: what GitHub's description says its update takes
// (repos/update), the default branch, the template flag and how pull requests are merged among them.
const WIRE = {
  description: "description",
  homepage: "homepage",
  private: "private",
  hasIssues: "has_issues",
  hasWiki: "has_wiki",
  hasProjects: "has_projects",
  deleteBranchOnMerge: "delete_branch_on_merge",
  isTemplate: "is_template",
  defaultBranch: "default_branch",
  allowSquashMerge: "allow_squash_merge",
  allowMergeCommit: "allow_merge_commit",
  allowRebaseMerge: "allow_rebase_merge",
  allowAutoMerge: "allow_auto_merge",
  allowUpdateBranch: "allow_update_branch",
  squashMergeCommitTitle: "squash_merge_commit_title",
  squashMergeCommitMessage: "squash_merge_commit_message",
  mergeCommitTitle: "merge_commit_title",
  mergeCommitMessage: "merge_commit_message",
  allowForking: "allow_forking",
  webCommitSignoffRequired: "web_commit_signoff_required",
  archived: "archived",
}

// What a repository's create doesn't take, and its update does: a default branch is one of the branches a repository
// has, and a new one has at most the one its first commit made.
const UPDATE_ONLY = ["default_branch", "allow_update_branch", "allow_forking", "web_commit_signoff_required"]

// 422 with this text: the owner already has a repository of the name, made between the look and the create.
const CODES = { "name already exists": "github.repos.NameTaken" }

const outputs = (repo) => ({
  id: repo.id,
  nodeId: repo.node_id ?? null,
  name: repo.name,
  fullName: repo.full_name,
  htmlUrl: repo.html_url,
  cloneUrl: repo.clone_url ?? null,
  sshUrl: repo.ssh_url ?? null,
  defaultBranch: repo.default_branch ?? null,
})

// Whether a repository GitHub shows is the one a row is about. A name can come to belong to another repository,
// after the one that had it was renamed or deleted: a repository is the same one for as long as it has its ID.
const same = (row, repo) => row === null || row === undefined || !plain(row.outputs) || row.outputs.id === undefined || row.outputs.id === repo.id

// The settings a declaration names that differ from what is live, under their wire names.
function changed(props, live) {
  const out = {}
  for (const [prop, wire] of Object.entries(WIRE)) {
    if (props[prop] !== undefined && !equal(props[prop], live === null ? undefined : live[wire])) out[wire] = props[prop]
  }
  return out
}

// GitHub's reads say a repository's projects are on again for a while after they were turned off: from about four
// seconds after the change every read did, for two to seven seconds, and then none, while the change's own answer and
// the reads before it said off (live 2026-12-11). A read that differs from what the row declares of such a setting is
// read again, a second apart, until it agrees or FLAP_MS have passed: a refresh right after an update doesn't report
// what GitHub takes back on its own, and a change that is real is reported that much later.
const FLAPPING = { hasProjects: "has_projects" }
const FLAP_MS = 20_000
const FLAP_PAUSE_MS = 1_000

// GitHub answers some settings without taking them, and says nothing: a private repository of an account on GitHub
// Free has no wiki, and has_wiki: true comes back false (live 2026-12-11). A setting the answer doesn't show is an
// error here, which a refresh would otherwise report as drift every time.
function taken(api, repo, sent) {
  const dropped = Object.entries(sent).filter(([wire, value]) => typeof value === "boolean" && typeof repo[wire] === "boolean" && repo[wire] !== value)
  if (dropped.length === 0) return repo
  throw typed(
    "github.Unsupported",
    "GitHub answered the change of " + api.owner + "/" + repo.name + " without taking " + dropped.map(([wire, value]) => wire + ": " + value).join(", ") +
      ", and said nothing of it. GitHub drops what the repository's plan doesn't have: a private repository of an account on GitHub Free has no wiki, for one. Declare what GitHub keeps, or make the repository public",
  )
}

// A repository's topics are set as a whole, and only when they differ.
async function ensureTopics(api, name, wanted, live) {
  if (wanted === undefined || equal([...wanted].sort(), [...(live ?? [])].sort())) return
  await api.request("PUT", api.repo(name, "/topics"), { json: { names: wanted } })
}

// Makes a repository that is there what the program declares. An archived repository takes no change but being
// unarchived, so that comes first, and archiving comes last.
async function ensure(api, live, props, name) {
  let repo = live
  const wanted = changed(props, live)
  if (name !== live.name) wanted.name = name
  if (live.archived === true && wanted.archived === false) {
    repo = await api.request("PATCH", api.repo(repo.name), { json: { archived: false } })
    delete wanted.archived
  }
  const { archived, ...settings } = wanted
  if (Object.keys(settings).length > 0) repo = taken(api, await api.request("PATCH", api.repo(repo.name), { json: settings, codes: CODES }), settings)
  await ensureTopics(api, repo.name, props.topics, live.topics)
  if (archived === true) repo = await api.request("PATCH", api.repo(repo.name), { json: { archived: true } })
  return repo
}

// Observe, then ensure (D23). A repository's physical ID is its name.
async function apply(api, { op, props, prior, physical, recovering }) {
  if (op === "update") {
    const live = await api.request("GET", api.repo(physical), { missing: true })
    if (live === null || !same(prior, live)) {
      throw coded("E_RESOURCE_GONE", "the repository " + api.owner + "/" + physical + " that this update expects no longer exists")
    }
    // The name is the program's, or else the one the repository was made with: a repository somebody renamed
    // gets it back.
    const repo = await ensure(api, live, props, props.name ?? physical)
    return { physical: repo.name, outputs: outputs(repo) }
  }
  const name = props.name ?? physical
  const live = await api.request("GET", api.repo(name), { missing: true })
  if (live !== null && !recovering) {
    throw coded(
      "E_OWNED",
      api.owner + " already has a repository named " + live.name + ", and this stack didn't make it",
      "adopt it with the option adopt: \"" + live.name + "\", or give this repository another name",
    )
  }
  if (live !== null) {
    const repo = await ensure(api, live, props, name)
    return { physical: repo.name, outputs: outputs(repo) }
  }
  // A repository is made under the caller's own account, or under an organization.
  const owner = await api.request("GET", "/users/" + api.segment(api.owner))
  const { archived, ...settings } = changed(props, null)
  const later = Object.fromEntries(Object.entries(settings).filter(([wire]) => UPDATE_ONLY.includes(wire)))
  const first = Object.fromEntries(Object.entries(settings).filter(([wire]) => !UPDATE_ONLY.includes(wire)))
  const made = await api.request("POST", owner.type === "Organization" ? "/orgs/" + api.segment(api.owner) + "/repos" : "/user/repos", {
    json: { name, ...first, auto_init: props.autoInit === true },
    codes: CODES,
  })
  // A repository that is made without what the program declares is an error: running the apply again, with what
  // GitHub keeps declared, finds it by its name and goes on from there.
  taken(api, made, first)
  await ensureTopics(api, made.name, props.topics, [])
  // What the create doesn't take is the update's, once the repository is there.
  const unchanged = Object.fromEntries(Object.entries(later).filter(([wire, value]) => !equal(made[wire], value)))
  let repo = Object.keys(unchanged).length === 0 ? made : taken(api, await api.request("PATCH", api.repo(made.name), { json: unchanged, codes: CODES }), unchanged)
  if (archived === true) repo = await api.request("PATCH", api.repo(repo.name), { json: { archived: true } })
  return { physical: repo.name, outputs: outputs(repo) }
}

async function read(api, input) {
  let repo = await api.request("GET", api.repo(input.physical), { missing: true })
  if (repo === null || !same(input.row, repo)) return null
  const declared = declaredBy(input)
  const flapping = (live) => Object.entries(FLAPPING).some(([prop, wire]) => declared[prop] !== undefined && !equal(declared[prop], live[wire]))
  for (const until = Date.now() + FLAP_MS; flapping(repo) && Date.now() + FLAP_PAUSE_MS <= until; ) {
    await time.sleep(FLAP_PAUSE_MS)
    const again = await api.request("GET", api.repo(input.physical), { missing: true })
    if (again === null || !same(input.row, again)) return null
    repo = again
  }
  const props = { name: repo.name, topics: sameItems(declared.topics, repo.topics ?? []) }
  for (const [prop, wire] of Object.entries(WIRE)) {
    // GitHub keeps a text that was never set as nothing, and one that was emptied too.
    props[prop] = repo[wire] ?? (declared[prop] === "" ? "" : null)
  }
  // Whether a repository began with a commit is a thing of its creation: nothing live says it.
  if (declared.autoInit !== undefined) props.autoInit = declared.autoInit
  return { physical: repo.name, props, outputs: outputs(repo) }
}

// Deleting a repository deletes everything in it, so the one that goes is the one the row is about: not another
// that has its name by now.
async function destroy(api, { physical, row }) {
  const live = await api.request("GET", api.repo(physical), { missing: true })
  if (live === null || !same(row, live)) return
  await api.request("DELETE", api.repo(live.name), { missing: true })
}

export const repository = { apply, read, destroy }

// The read of one repository of the owner. Null when there is none of the name.
export async function repositoryByName(api, args) {
  const repo = await api.request("GET", api.repo(args.name), { missing: true })
  if (repo === null) return null
  return {
    id: repo.id,
    name: repo.name,
    fullName: repo.full_name,
    private: repo.private === true,
    archived: repo.archived === true,
    defaultBranch: repo.default_branch ?? null,
    description: repo.description ?? null,
    htmlUrl: repo.html_url,
    topics: repo.topics ?? [],
  }
}
