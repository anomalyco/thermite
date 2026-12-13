// What a repository holds: a label, a file, a variable. Each is in its repository by the repository's ID, which a
// repository keeps for as long as it exists, and not by its name, which changes when it is renamed. A row records
// that ID, and the driver reaches the repository by it: a rename, by a deploy or by hand, changes nothing of what
// the repository holds.

import { typed } from "./api.js"
import { plain } from "./shape.js"

// The physical ID of something a repository holds is the repository's name and its own, "site/bug" or
// "site/docs/index.md": what a program adopts it by. A repository's name has no slash in it.
export function held(physical) {
  const at = String(physical).indexOf("/")
  return [physical.slice(0, at), physical.slice(at + 1)]
}

// The ID of the repository a row's thing is in, when the row has it.
const known = (row) => (plain(row) && plain(row.outputs) && typeof row.outputs.repositoryId === "number" ? row.outputs.repositoryId : undefined)

// The path of a repository by its ID, and of something in it.
const byId = (id, rest = "") => "/repositories/" + id + rest

// The repository a create or an update works in: the one the declaration names, which has to exist. For an update
// it also has to be the repository the row's thing is in. Under another name it is the same repository, and the
// thing stays where it is. Another repository is another thing: nothing moves between repositories.
export async function home(api, { op, props, prior, physical }, what) {
  const repo = await api.request("GET", api.repo(props.repository), { missing: true })
  if (repo === null) throw typed("github.NotFound", "there is no repository " + api.owner + "/" + props.repository + " for " + what)
  if (op === "update") {
    let id = known(prior)
    if (id === undefined) {
      // A row that doesn't have the ID yet: the name its thing was made under still leads to the repository.
      const before = await api.request("GET", api.repo(held(physical)[0]), { missing: true })
      id = before === null ? undefined : before.id
    }
    if (id !== undefined && id !== repo.id) {
      throw typed(
        "github.OtherRepository",
        what + " is in the repository with the ID " + id + ", and the program now names " + repo.full_name + " (ID " + repo.id +
          "), which is another repository. Nothing moves from one repository to another: declare it under another ID, " +
          "so that the plan shows this one deleted and a new one made",
      )
    }
  }
  return { id: repo.id, name: repo.name, at: (rest) => byId(repo.id, rest) }
}

// The repository a read or a destroy works in: the one the row's thing is in, by its ID, or for a thing that is
// adopted, and for a row without the ID, the one its physical ID names. Null when that repository is gone.
export async function homeOfRow(api, row, physical) {
  const id = known(row)
  if (id !== undefined) return { id, at: (rest) => byId(id, rest) }
  const repo = await api.request("GET", api.repo(held(physical)[0]), { missing: true })
  return repo === null ? null : { id: repo.id, at: (rest) => byId(repo.id, rest) }
}