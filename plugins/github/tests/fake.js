// A fake of the part of GitHub's API the plugin uses, for "thermite plugin test": repositories of one user and of one
// organization the user is in, with their labels, files and Actions variables, kept in memory, and every type the
// factory generated (scripts/factory), from its table. It answers as GitHub does where the driver would know the
// difference: what a create that exists says, what a write of a file that changed says, the names it keeps in its own
// spelling, and where it sends a caller that asks for a repository under a name it had before.
//
// handle() gets one request, { method, path, query, headers, body }, and what the fake holds, and returns
// { status, headers, body, state }. It is pure: what it remembers is the state it hands back.

// The user every token of the fake belongs to, and the organization the user is an admin of.
const USER = "thermite-fake"
const ORG = "thermite-fake-org"

const answer = (status, body, state) => ({ status, body, state })
const missing = (state) => answer(404, { message: "Not Found" }, state)
const invalid = (state, resource, code, message) => answer(422, { message: "Validation Failed", errors: [{ resource, code, message }] }, state)

// The owners the fake has, by their logins in lower case: GitHub takes a login in any case.
const OWNERS = { [USER]: { login: USER, id: 1, type: "User" }, [ORG]: { login: ORG, id: 2, type: "Organization" } }
const ownerOf = (login) => OWNERS[String(login).toLowerCase()]

// A repository is kept under its owner's login and its name: "thermite-fake/site".
const keyOf = (owner, name) => owner + "/" + name

// Everything of a repository that holds its name.
const addresses = (owner, name) => ({
  name,
  full_name: owner + "/" + name,
  html_url: "https://github.com/" + owner + "/" + name,
  clone_url: "https://github.com/" + owner + "/" + name + ".git",
  ssh_url: "git@github.com:" + owner + "/" + name + ".git",
})

// What a repository is made with, and the settings GitHub gives one that its create leaves out.
function repository(id, owner, name, body) {
  return {
    allow_merge_commit: true,
    allow_squash_merge: true,
    allow_rebase_merge: true,
    allow_auto_merge: false,
    allow_update_branch: false,
    allow_forking: false,
    squash_merge_commit_title: "COMMIT_OR_PR_TITLE",
    squash_merge_commit_message: "COMMIT_MESSAGES",
    merge_commit_title: "MERGE_MESSAGE",
    merge_commit_message: "PR_TITLE",
    has_discussions: false,
    is_template: false,
    web_commit_signoff_required: false,
    ...body,
    id,
    node_id: "R_" + id,
    owner: { login: owner, type: ownerOf(owner).type },
    ...addresses(owner, name),
    private: body.private === true,
    visibility: body.private === true ? "private" : "public",
    description: body.description ?? null,
    homepage: body.homepage ?? null,
    has_issues: body.has_issues ?? true,
    has_wiki: body.has_wiki ?? true,
    has_projects: body.has_projects ?? true,
    delete_branch_on_merge: body.delete_branch_on_merge ?? false,
    archived: false,
    topics: [],
    default_branch: "main",
    created_at: "2026-12-07T00:00:00Z",
  }
}

// What a repository holds besides itself, by its key: { labels, files, variables }.
const inside = (state, key) => (state.inside ?? {})[key] ?? { labels: {}, files: {}, variables: {} }
const keep = (state, key, held) => ({ ...state, inside: { ...(state.inside ?? {}), [key]: held } })

function without(map, key) {
  const rest = { ...map }
  delete rest[key]
  return rest
}

// The generated items that are a repository's, whose keys begin with its own: taken away with it, or moved with it
// when it is renamed.
function generatedOf(state, key, rename) {
  const out = {}
  for (const [type, items] of Object.entries(state.generated ?? {})) {
    out[type] = {}
    for (const [at, item] of Object.entries(items)) {
      const its = at === key || at.startsWith(key + "/")
      if (!its) out[type][at] = item
      else if (rename !== undefined) out[type][rename + at.slice(key.length)] = item
    }
  }
  return out
}

// One of the things a repository holds that the types written by hand make: its topics, its labels, its files or its
// variables. Null for anything else, which the generated types' table answers.
function held(request, state, repo, rest) {
  const body = request.body ?? {}
  const key = keyOf(repo.owner.login, repo.name)
  const all = inside(state, key)
  const next = (state.next ?? 0) + 1
  if (rest[0] === "topics" && rest.length === 1) {
    if (request.method === "GET") return answer(200, { names: repo.topics ?? [] }, state)
    if (request.method === "PUT") {
      const repos = { ...state.repos, [key]: { ...repo, topics: body.names ?? [] } }
      return answer(200, { names: body.names ?? [] }, { ...state, repos })
    }
  }
  if (rest[0] === "labels") {
    const name = rest[1]
    const found = name === undefined ? undefined : all.labels[name]
    const url = (label) => "https://api.github.com/repos/" + repo.full_name + "/labels/" + label
    if (request.method === "GET" && name === undefined) return answer(200, Object.values(all.labels), state)
    if (request.method === "POST" && name === undefined) {
      if (all.labels[body.name] !== undefined) return invalid(state, "Label", "already_exists", "name already exists")
      const made = { id: next, node_id: "L_" + next, url: url(body.name), name: body.name, color: body.color, description: body.description ?? null, default: false }
      return answer(201, made, { ...keep(state, key, { ...all, labels: { ...all.labels, [made.name]: made } }), next })
    }
    if (found === undefined) return missing(state)
    if (request.method === "GET") return answer(200, found, state)
    if (request.method === "DELETE") return answer(204, null, keep(state, key, { ...all, labels: without(all.labels, name) }))
    if (request.method === "PATCH") {
      const renamed = body.new_name ?? name
      const made = { ...found, name: renamed, url: url(renamed), color: body.color ?? found.color, description: body.description ?? found.description }
      return answer(200, made, keep(state, key, { ...all, labels: { ...without(all.labels, name), [renamed]: made } }))
    }
  }
  if (rest[0] === "contents" && rest.length > 1) {
    const path = rest.slice(1).join("/")
    const found = all.files[path]
    const shown = (file) => ({ type: "file", encoding: "base64", name: rest[rest.length - 1], path, sha: file.sha, content: file.content, html_url: repo.html_url + "/blob/main/" + path })
    if (request.method === "GET") return found === undefined ? missing(state) : answer(200, shown(found), state)
    if (request.method === "PUT") {
      // A write names the version it replaces: one that is stale is refused.
      if (found !== undefined && body.sha !== found.sha) return answer(409, { message: path + " does not match " + (body.sha ?? "no sha") }, state)
      if (found === undefined && body.sha !== undefined) return missing(state)
      const made = { sha: "blob" + next, content: body.content }
      const after = { ...keep(state, key, { ...all, files: { ...all.files, [path]: made } }), next }
      return answer(found === undefined ? 201 : 200, { content: shown(made), commit: { sha: "commit" + next, message: body.message } }, after)
    }
    if (request.method === "DELETE") {
      if (found === undefined) return missing(state)
      if (body.sha !== found.sha) return answer(409, { message: path + " does not match " + body.sha }, state)
      return answer(200, { content: null, commit: { sha: "commit" + next } }, { ...keep(state, key, { ...all, files: without(all.files, path) }), next })
    }
  }
  if (rest[0] === "actions" && rest[1] === "variables" && rest.length <= 3) {
    // GitHub keeps a variable's name in capitals.
    const name = rest[2] === undefined ? undefined : rest[2].toUpperCase()
    const found = name === undefined ? undefined : all.variables[name]
    if (request.method === "GET" && name === undefined) {
      const variables = Object.values(all.variables)
      return answer(200, { total_count: variables.length, variables }, state)
    }
    if (request.method === "POST" && name === undefined) {
      const made = { name: String(body.name).toUpperCase(), value: body.value, created_at: "2026-12-07T00:00:00Z", updated_at: "2026-12-07T00:00:00Z" }
      if (all.variables[made.name] !== undefined) return answer(409, { message: "Already exists - Variable already exists" }, state)
      return answer(201, {}, keep(state, key, { ...all, variables: { ...all.variables, [made.name]: made } }))
    }
    if (found === undefined) return missing(state)
    if (request.method === "GET") return answer(200, found, state)
    if (request.method === "DELETE") return answer(204, null, keep(state, key, { ...all, variables: without(all.variables, name) }))
    if (request.method === "PATCH") {
      const made = { ...found, value: body.value ?? found.value, updated_at: "2026-12-07T00:00:01Z" }
      return answer(204, null, keep(state, key, { ...all, variables: { ...all.variables, [name]: made } }))
    }
  }
  return null
}

// A repository, and with more of the path, what it holds: what the types written by hand make, else a generated
// type's.
function repositoryAt(request, state, repo, rest, parts) {
  if (rest.length > 0) return held(request, state, repo, rest) ?? generated(request, state, ["repos", repo.owner.login, repo.name, ...rest]) ?? missing(state)
  const body = request.body ?? {}
  const repos = state.repos ?? {}
  const was = state.was ?? {}
  const key = keyOf(repo.owner.login, repo.name)
  if (request.method === "GET") return answer(200, repo, state)
  if (request.method === "DELETE") {
    // The names a repository had go with it, and so does everything in it.
    const names = Object.fromEntries(Object.entries(was).filter(([, id]) => id !== repo.id))
    return answer(204, null, { ...state, repos: without(repos, key), inside: without(state.inside ?? {}, key), was: names, generated: generatedOf(state, key) })
  }
  if (request.method === "PATCH") {
    // An archived repository is read-only: the one change it takes is being unarchived.
    if (repo.archived && body.archived !== false) return answer(403, { message: "Repository was archived so is read-only." }, state)
    const name = body.name ?? repo.name
    const renamed = keyOf(repo.owner.login, name)
    if (name !== repo.name && repos[renamed] !== undefined) return invalid(state, "Repository", "custom", "name already exists on this account")
    const made = { ...repo, ...body, owner: repo.owner, ...addresses(repo.owner.login, name) }
    const all = state.inside ?? {}
    const moved = { ...without(all, key), ...(all[key] === undefined ? {} : { [renamed]: all[key] }) }
    // A repository that is renamed goes on answering to the name it had.
    const names = name === repo.name ? was : { ...without(was, renamed), [key]: repo.id }
    const generatedNow = name === repo.name ? state.generated : generatedOf(state, key, renamed)
    return answer(200, made, { ...state, repos: { ...without(repos, key), [renamed]: made }, inside: moved, was: names, generated: generatedNow })
  }
  return missing(state)
}

// Where GitHub sends a caller that asks under a name a repository had before it was renamed: to the repository by
// its ID, with 301 for a read and 307 for a change.
function sentOn(request, state, id, rest) {
  const query = Object.entries(request.query ?? {})
    .map(([name, value]) => encodeURIComponent(name) + "=" + encodeURIComponent(value))
    .join("&")
  const location = "http://" + request.headers.host + "/repositories/" + id + rest.map((part) => "/" + encodeURIComponent(part)).join("") + (query === "" ? "" : "?" + query)
  return { status: request.method === "GET" ? 301 : 307, headers: { location }, body: { message: "Moved Permanently", url: location }, state }
}

// A repository made by POST /user/repos or POST /orgs/{org}/repos.
function made(state, owner, body) {
  const repos = state.repos ?? {}
  const key = keyOf(owner, body.name)
  if (repos[key] !== undefined) return invalid(state, "Repository", "custom", "name already exists on this account")
  const next = (state.next ?? 0) + 1
  const repo = repository(next, owner, body.name, body)
  // A name that is taken again no longer leads to the repository that had it.
  return answer(201, repo, { ...state, next, repos: { ...repos, [key]: repo }, was: without(state.was ?? {}, key) })
}

export function handle(request, state) {
  // Every call of the API carries a token.
  if (!String(request.headers.authorization ?? "").startsWith("Bearer ")) return answer(401, { message: "Requires authentication" }, state)
  const parts = request.path.split("/").filter((part) => part !== "").map(decodeURIComponent)
  const body = request.body ?? {}
  const repos = state.repos ?? {}
  if (request.method === "GET" && request.path === "/user") {
    return answer(200, { login: USER, id: 1, name: "Thermite's fake", type: "User", html_url: "https://github.com/" + USER }, state)
  }
  if (request.method === "GET" && parts[0] === "users" && parts.length === 2) {
    const owner = ownerOf(parts[1])
    return owner === undefined ? missing(state) : answer(200, owner, state)
  }
  // The user is an admin of the organization, and of no other.
  if (request.method === "GET" && parts[0] === "user" && parts[1] === "memberships" && parts[2] === "orgs" && parts.length === 4) {
    if (ownerOf(parts[3])?.type !== "Organization") return missing(state)
    return answer(200, { state: "active", role: "admin", organization: { login: ORG, id: 2 }, user: { login: USER, id: 1 } }, state)
  }
  if (request.method === "POST" && request.path === "/user/repos") return made(state, USER, body)
  if (request.method === "POST" && parts[0] === "orgs" && parts[2] === "repos" && parts.length === 3) {
    return ownerOf(parts[1])?.type === "Organization" ? made(state, ORG, body) : missing(state)
  }
  if (parts[0] === "repos" && parts.length >= 3 && ownerOf(parts[1]) !== undefined) {
    const owner = ownerOf(parts[1]).login
    const repo = repos[keyOf(owner, parts[2])]
    if (repo !== undefined) return repositoryAt(request, state, repo, parts.slice(3), parts)
    const id = (state.was ?? {})[keyOf(owner, parts[2])]
    return id === undefined ? missing(state) : sentOn(request, state, id, parts.slice(3))
  }
  if (parts[0] === "repositories" && parts.length >= 2) {
    const repo = Object.values(repos).find((candidate) => String(candidate.id) === parts[1])
    return repo === undefined ? missing(state) : repositoryAt(request, state, repo, parts.slice(2), parts)
  }
  // An organization's, the user's own, and what else the generated types make.
  if (parts[0] === "orgs" && ownerOf(parts[1])?.type !== "Organization") return missing(state)
  return generated(request, state, parts) ?? missing(state)
}

// ---- the types the factory generated -------------------------------------------------------------------------------
// One handler for all of them, from the factory's table below: where each type is made, read, changed and deleted,
// which field holds its ID, what names it, what the API never reports back. A patch of the generated layer that
// changes how the API answers changes this table with it, so the plugin and its fake agree.

// factory:begin
// Written by scripts/factory from the generated layer, one type a line. Not edited by hand.
const GENERATED_TYPES = [
  "\"github.actions.EnvironmentSecret\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /repos/{owner}/{repo}/environments/{environment_name}/secrets/{secret_name}\",\"read\":\"GET /repos/{owner}/{repo}/environments/{environment_name}/secrets/{secret_name}\",\"update\":\"PUT ~\",\"delete\":\"DELETE ~\",\"list\":\"GET /repos/{owner}/{repo}/environments/{environment_name}/secrets\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[\"encrypted_value\",\"key_id\"],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"],\"sealed\":{\"field\":\"encrypted_value\",\"key\":\"GET /repos/{owner}/{repo}/environments/{environment_name}/secrets/public-key\"},\"listField\":\"secrets\"}",
  "\"github.actions.EnvironmentVariable\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /repos/{owner}/{repo}/environments/{environment_name}/variables\",\"read\":\"GET /repos/{owner}/{repo}/environments/{environment_name}/variables/{name}\",\"update\":\"PATCH ~\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\"},\"own\":\"name\",\"idField\":\"name\",\"named\":true,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"],\"listField\":\"variables\"}",
  "\"github.actions.HostedRunner\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /orgs/{org}/actions/hosted-runners\",\"read\":\"GET /orgs/{org}/actions/hosted-runners/{hosted_runner_id}\",\"update\":\"PATCH ~\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\"},\"own\":\"hosted_runner_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"image\",\"size\",\"enable_static_ip\"],\"secrets\":[],\"listField\":\"runners\"}",
  "\"github.actions.OrganizationOidcSubjectClaimTemplate\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /orgs/{org}/actions/oidc/customization/sub\",\"read\":\"GET /orgs/{org}/actions/oidc/customization/sub\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"github.actions.OrganizationPermissions\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /orgs/{org}/actions/permissions\",\"read\":\"GET /orgs/{org}/actions/permissions\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"github.actions.OrganizationSecret\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /orgs/{org}/actions/secrets/{secret_name}\",\"read\":\"GET /orgs/{org}/actions/secrets/{secret_name}\",\"update\":\"PUT ~\",\"delete\":\"DELETE ~\",\"list\":\"GET /orgs/{org}/actions/secrets\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[\"selected_repository_ids\",\"encrypted_value\",\"key_id\"],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"],\"sealed\":{\"field\":\"encrypted_value\",\"key\":\"GET /orgs/{org}/actions/secrets/public-key\"},\"listField\":\"secrets\"}",
  "\"github.actions.OrganizationSecretRepositories\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /orgs/{org}/actions/secrets/{secret_name}/repositories\",\"read\":\"GET /orgs/{org}/actions/secrets/{secret_name}/repositories\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[\"selected_repository_ids\"],\"secrets\":[]}",
  "\"github.actions.OrganizationVariable\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /orgs/{org}/actions/variables\",\"read\":\"GET /orgs/{org}/actions/variables/{name}\",\"update\":\"PATCH ~\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\"},\"own\":\"name\",\"idField\":\"name\",\"named\":true,\"identity\":null,\"writeOnly\":[\"selected_repository_ids\"],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"],\"listField\":\"variables\"}",
  "\"github.actions.OrganizationVariableRepositories\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /orgs/{org}/actions/variables/{name}/repositories\",\"read\":\"GET /orgs/{org}/actions/variables/{name}/repositories\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[\"selected_repository_ids\"],\"secrets\":[]}",
  "\"github.actions.OrganizationWorkflowPermissions\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /orgs/{org}/actions/permissions/workflow\",\"read\":\"GET /orgs/{org}/actions/permissions/workflow\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"github.actions.RepositoryAccessLevel\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /repos/{owner}/{repo}/actions/permissions/access\",\"read\":\"GET /repos/{owner}/{repo}/actions/permissions/access\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"github.actions.RepositoryOidcSubjectClaimTemplate\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /repos/{owner}/{repo}/actions/oidc/customization/sub\",\"read\":\"GET /repos/{owner}/{repo}/actions/oidc/customization/sub\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"github.actions.RepositoryPermissions\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /repos/{owner}/{repo}/actions/permissions\",\"read\":\"GET /repos/{owner}/{repo}/actions/permissions\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"github.actions.RepositoryWorkflowPermissions\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /repos/{owner}/{repo}/actions/permissions/workflow\",\"read\":\"GET /repos/{owner}/{repo}/actions/permissions/workflow\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"github.actions.RunnerGroup\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /orgs/{org}/actions/runner-groups\",\"read\":\"GET /orgs/{org}/actions/runner-groups/{runner_group_id}\",\"update\":\"PATCH ~\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\"},\"own\":\"runner_group_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"selected_repository_ids\",\"runners\"],\"secrets\":[],\"listField\":\"runner_groups\"}",
  "\"github.actions.Secret\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /repos/{owner}/{repo}/actions/secrets/{secret_name}\",\"read\":\"GET /repos/{owner}/{repo}/actions/secrets/{secret_name}\",\"update\":\"PUT ~\",\"delete\":\"DELETE ~\",\"list\":\"GET /repos/{owner}/{repo}/actions/secrets\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[\"encrypted_value\",\"key_id\"],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"],\"sealed\":{\"field\":\"encrypted_value\",\"key\":\"GET /repos/{owner}/{repo}/actions/secrets/public-key\"},\"listField\":\"secrets\"}",
  "\"github.codespaces.OrganizationSecret\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /orgs/{org}/codespaces/secrets/{secret_name}\",\"read\":\"GET /orgs/{org}/codespaces/secrets/{secret_name}\",\"update\":\"PUT ~\",\"delete\":\"DELETE ~\",\"list\":\"GET /orgs/{org}/codespaces/secrets\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[\"selected_repository_ids\",\"encrypted_value\",\"key_id\"],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"],\"sealed\":{\"field\":\"encrypted_value\",\"key\":\"GET /orgs/{org}/codespaces/secrets/public-key\"},\"listField\":\"secrets\"}",
  "\"github.codespaces.OrganizationSecretRepositories\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /orgs/{org}/codespaces/secrets/{secret_name}/repositories\",\"read\":\"GET /orgs/{org}/codespaces/secrets/{secret_name}/repositories\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[\"selected_repository_ids\"],\"secrets\":[]}",
  "\"github.codespaces.Secret\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /repos/{owner}/{repo}/codespaces/secrets/{secret_name}\",\"read\":\"GET /repos/{owner}/{repo}/codespaces/secrets/{secret_name}\",\"update\":\"PUT ~\",\"delete\":\"DELETE ~\",\"list\":\"GET /repos/{owner}/{repo}/codespaces/secrets\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[\"encrypted_value\",\"key_id\"],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"],\"sealed\":{\"field\":\"encrypted_value\",\"key\":\"GET /repos/{owner}/{repo}/codespaces/secrets/public-key\"},\"listField\":\"secrets\"}",
  "\"github.codespaces.UserSecret\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /user/codespaces/secrets/{secret_name}\",\"read\":\"GET /user/codespaces/secrets/{secret_name}\",\"update\":\"PUT ~\",\"delete\":\"DELETE ~\",\"list\":\"GET /user/codespaces/secrets\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[\"selected_repository_ids\",\"encrypted_value\",\"key_id\"],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"],\"sealed\":{\"field\":\"encrypted_value\",\"key\":\"GET /user/codespaces/secrets/public-key\"},\"listField\":\"secrets\"}",
  "\"github.dependabot.OrganizationSecret\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /orgs/{org}/dependabot/secrets/{secret_name}\",\"read\":\"GET /orgs/{org}/dependabot/secrets/{secret_name}\",\"update\":\"PUT ~\",\"delete\":\"DELETE ~\",\"list\":\"GET /orgs/{org}/dependabot/secrets\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[\"selected_repository_ids\",\"encrypted_value\",\"key_id\"],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"],\"sealed\":{\"field\":\"encrypted_value\",\"key\":\"GET /orgs/{org}/dependabot/secrets/public-key\"},\"listField\":\"secrets\"}",
  "\"github.dependabot.OrganizationSecretRepositories\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /orgs/{org}/dependabot/secrets/{secret_name}/repositories\",\"read\":\"GET /orgs/{org}/dependabot/secrets/{secret_name}/repositories\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[\"selected_repository_ids\"],\"secrets\":[]}",
  "\"github.dependabot.Secret\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /repos/{owner}/{repo}/dependabot/secrets/{secret_name}\",\"read\":\"GET /repos/{owner}/{repo}/dependabot/secrets/{secret_name}\",\"update\":\"PUT ~\",\"delete\":\"DELETE ~\",\"list\":\"GET /repos/{owner}/{repo}/dependabot/secrets\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[\"encrypted_value\",\"key_id\"],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"],\"sealed\":{\"field\":\"encrypted_value\",\"key\":\"GET /repos/{owner}/{repo}/dependabot/secrets/public-key\"},\"listField\":\"secrets\"}",
  "\"github.issues.Issue\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /repos/{owner}/{repo}/issues\",\"read\":\"GET /repos/{owner}/{repo}/issues/{issue_number}\",\"update\":\"PATCH ~\",\"delete\":\"PATCH ~\",\"list\":\"GET ^\"},\"own\":\"issue_number\",\"idField\":\"number\",\"named\":false,\"identity\":null,\"writeOnly\":[\"parent_issue_id\"],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"],\"fills\":{\"state\":\"open\"},\"deleteBody\":{\"state\":\"closed\"}}",
  "\"github.issues.Milestone\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /repos/{owner}/{repo}/milestones\",\"read\":\"GET /repos/{owner}/{repo}/milestones/{milestone_number}\",\"update\":\"PATCH ~\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\"},\"own\":\"milestone_number\",\"idField\":\"number\",\"named\":false,\"identity\":[\"title\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"github.orgs.Block\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /orgs/{org}/blocks/{username}\",\"read\":\"GET /orgs/{org}/blocks/{username}\",\"delete\":\"DELETE ~\",\"list\":\"GET /orgs/{org}/blocks\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"github.orgs.CustomProperty\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /orgs/{org}/properties/schema/{custom_property_name}\",\"read\":\"GET /orgs/{org}/properties/schema/{custom_property_name}\",\"update\":\"PUT ~\",\"delete\":\"DELETE ~\",\"list\":\"GET /orgs/{org}/properties/schema\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"github.orgs.Membership\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /orgs/{org}/memberships/{username}\",\"read\":\"GET /orgs/{org}/memberships/{username}\",\"update\":\"PUT ~\",\"delete\":\"DELETE ~\",\"list\":\"GET /orgs/{org}/members\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"github.orgs.Ruleset\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /orgs/{org}/rulesets\",\"read\":\"GET /orgs/{org}/rulesets/{ruleset_id}\",\"update\":\"PUT ~\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\"},\"own\":\"ruleset_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"github.orgs.Settings\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PATCH /orgs/{org}\",\"read\":\"GET /orgs/{org}\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"github.orgs.Webhook\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /orgs/{org}/hooks\",\"read\":\"GET /orgs/{org}/hooks/{hook_id}\",\"update\":\"PATCH ~\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\"},\"own\":\"hook_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"config.url\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"updated_at\",\"created_at\"]}",
  "\"github.pulls.PullRequest\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /repos/{owner}/{repo}/pulls\",\"read\":\"GET /repos/{owner}/{repo}/pulls/{pull_number}\",\"update\":\"PATCH ~\",\"delete\":\"PATCH ~\",\"list\":\"GET ^\"},\"own\":\"pull_number\",\"idField\":\"number\",\"named\":false,\"identity\":[\"title\"],\"writeOnly\":[\"head_repo\",\"issue\"],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"],\"fills\":{\"state\":\"open\"},\"deleteBody\":{\"state\":\"closed\"}}",
  "\"github.repos.AutolinkReference\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /repos/{owner}/{repo}/autolinks\",\"read\":\"GET /repos/{owner}/{repo}/autolinks/{autolink_id}\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\"},\"own\":\"autolink_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"key_prefix\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"updated_at\"]}",
  "\"github.repos.BranchProtection\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /repos/{owner}/{repo}/branches/{branch}/protection\",\"read\":\"GET /repos/{owner}/{repo}/branches/{branch}/protection\",\"update\":\"PUT ~\",\"delete\":\"DELETE ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"github.repos.Collaborator\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /repos/{owner}/{repo}/collaborators/{username}\",\"read\":\"GET /repos/{owner}/{repo}/collaborators/{username}\",\"update\":\"PUT ~\",\"delete\":\"DELETE ~\",\"list\":\"GET /repos/{owner}/{repo}/collaborators\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"github.repos.CustomProperty\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PATCH /repos/{owner}/{repo}/properties/values\",\"read\":\"GET /repos/{owner}/{repo}/properties/values\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"github.repos.DependabotSecurityUpdates\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /repos/{owner}/{repo}/automated-security-fixes\",\"read\":\"GET /repos/{owner}/{repo}/automated-security-fixes\",\"delete\":\"DELETE ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"github.repos.DeployKey\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /repos/{owner}/{repo}/keys\",\"read\":\"GET /repos/{owner}/{repo}/keys/{key_id}\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\"},\"own\":\"key_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"title\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"github.repos.Environment\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /repos/{owner}/{repo}/environments/{environment_name}\",\"read\":\"GET /repos/{owner}/{repo}/environments/{environment_name}\",\"update\":\"PUT ~\",\"delete\":\"DELETE ~\",\"list\":\"GET /repos/{owner}/{repo}/environments\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[\"wait_timer\",\"prevent_self_review\",\"reviewers\"],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"],\"fills\":{\"name\":\"{environment_name}\"},\"listField\":\"environments\"}",
  "\"github.repos.EnvironmentDeploymentPolicy\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /repos/{owner}/{repo}/environments/{environment_name}/deployment-branch-policies\",\"read\":\"GET /repos/{owner}/{repo}/environments/{environment_name}/deployment-branch-policies/{branch_policy_id}\",\"update\":\"PUT ~\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\"},\"own\":\"branch_policy_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"listField\":\"branch_policies\"}",
  "\"github.repos.Pages\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"POST /repos/{owner}/{repo}/pages\",\"read\":\"GET /repos/{owner}/{repo}/pages\",\"update\":\"PUT ~\",\"delete\":\"DELETE ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"github.repos.Release\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /repos/{owner}/{repo}/releases\",\"read\":\"GET /repos/{owner}/{repo}/releases/{release_id}\",\"update\":\"PATCH ~\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\"},\"own\":\"release_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"tag_name\"],\"writeOnly\":[\"discussion_category_name\",\"generate_release_notes\",\"make_latest\"],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"github.repos.Ruleset\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /repos/{owner}/{repo}/rulesets\",\"read\":\"GET /repos/{owner}/{repo}/rulesets/{ruleset_id}\",\"update\":\"PUT ~\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\"},\"own\":\"ruleset_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"github.repos.Topics\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /repos/{owner}/{repo}/topics\",\"read\":\"GET /repos/{owner}/{repo}/topics\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"github.repos.VulnerabilityAlerts\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /repos/{owner}/{repo}/vulnerability-alerts\",\"read\":\"GET /repos/{owner}/{repo}/vulnerability-alerts\",\"delete\":\"DELETE ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"github.repos.Webhook\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /repos/{owner}/{repo}/hooks\",\"read\":\"GET /repos/{owner}/{repo}/hooks/{hook_id}\",\"update\":\"PATCH ~\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\"},\"own\":\"hook_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"config.url\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"updated_at\",\"created_at\"]}",
  "\"github.teams.Membership\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /orgs/{org}/teams/{team_slug}/memberships/{username}\",\"read\":\"GET /orgs/{org}/teams/{team_slug}/memberships/{username}\",\"update\":\"PUT ~\",\"delete\":\"DELETE ~\",\"list\":\"GET /orgs/{org}/teams/{team_slug}/members\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"github.teams.Repository\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /orgs/{org}/teams/{team_slug}/repos/{owner}/{repo}\",\"read\":\"GET /orgs/{org}/teams/{team_slug}/repos/{owner}/{repo}\",\"update\":\"PUT ~\",\"delete\":\"DELETE ~\",\"list\":\"GET /orgs/{org}/teams/{team_slug}/repos\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[\"permission\"],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"github.teams.Team\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /orgs/{org}/teams\",\"read\":\"GET /orgs/{org}/teams/{team_slug}\",\"update\":\"PATCH ~\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\"},\"own\":\"team_slug\",\"idField\":\"slug\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"maintainers\",\"repo_names\",\"parent_team_id\",\"parent_team_slug\"],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"],\"fills\":{\"slug\":\"{name}\"}}",
  "\"github.users.GpgKey\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /user/gpg_keys\",\"read\":\"GET /user/gpg_keys/{gpg_key_id}\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\"},\"own\":\"gpg_key_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"armored_public_key\"],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"github.users.SshKey\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /user/keys\",\"read\":\"GET /user/keys/{key_id}\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\"},\"own\":\"key_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"title\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
]
// factory:end

// The factory's table, read: an operation at the read's path is written "METHOD ~" in it, and one at the path a
// create posts to "METHOD ^", which keeps the table small enough for a program.
function generatedTypes() {
  const all = JSON.parse("{" + GENERATED_TYPES.join(",") + "}")
  for (const entry of Object.values(all)) {
    const read = entry.ops.read.slice(entry.ops.read.indexOf(" ") + 1)
    const create = entry.ops.create.slice(entry.ops.create.indexOf(" ") + 1)
    for (const [name, text] of Object.entries(entry.ops)) entry.ops[name] = text.endsWith(" ~") ? text.slice(0, -1) + read : text.endsWith(" ^") ? text.slice(0, -1) + create : text
  }
  return all
}

// The parameters of a path template in a path, or null when the path is not of that template. An owner is the one
// the fake has, in its own spelling.
function matched(template, parts) {
  const pattern = template.split("/").filter((part) => part !== "")
  if (pattern.length !== parts.length) return null
  const values = {}
  for (let at = 0; at < pattern.length; at++) {
    const parameter = /^\{(.+)\}$/.exec(pattern[at])
    if (parameter !== null) values[parameter[1]] = parameter[1] === "owner" || parameter[1] === "org" ? ownerOf(parts[at])?.login ?? parts[at] : parts[at]
    else if (pattern[at] !== parts[at]) return null
  }
  return values
}

const opParts = (text) => ({ method: text.slice(0, text.indexOf(" ")), path: text.slice(text.indexOf(" ") + 1) })

const plainItem = (value) => value !== null && typeof value === "object" && !Array.isArray(value)

// What a generated item shows: what it was given, without what the API never reports.
function shown(entry, item) {
  const out = {}
  for (const [field, value] of Object.entries(item)) if (!entry.writeOnly.includes(field) && !field.startsWith("$")) out[field] = value
  return out
}

// The value at a field's path: "config.url" is a field inside another.
const valueAt = (value, path) => path.split(".").reduce((inside, step) => (plainItem(inside) ? inside[step] : undefined), value)

// What the fake fills in: a "{field}" is that field of the body.
function templated(fill, body) {
  if (typeof fill === "string") return /^\{[^}]+\}$/.test(fill) ? valueAt(body, fill.slice(1, -1)) ?? null : fill
  if (Array.isArray(fill)) return fill.map((each) => templated(each, body))
  if (plainItem(fill)) return Object.fromEntries(Object.entries(fill).map(([key, each]) => [key, templated(each, body)]))
  return fill
}

// What a generated item starts as: the times GitHub stamps it with, and what a fake patch fills in, where "{field}" is
// a field of the body or a parameter of the path (an environment's name is its path's).
function filled(entry, body, id, values = {}) {
  const out = {}
  for (const field of entry.stamps ?? []) out[field] = "2026-12-10T00:00:00Z"
  for (const field of entry.numbered ?? []) out[field] = 1765324800
  for (const field of entry.secrets) out[field] = "fake-secret-" + id
  if (entry.status !== undefined) out.status = entry.status
  return { ...out, ...templated(entry.fills ?? {}, { ...values, ...body }), ...body }
}

// The public key the fake gives for every secret that is sent sealed (GET .../secrets/public-key): RFC 7748's X25519
// public key of Bob, a point a sealed box takes. The fake holds no private key and can't open a box: what it holds a
// write to is the ID of the key it gave, and a box as long as one is at least, its sender's public key and its tag
// (libsodium's crypto_box_SEALBYTES) before what it seals.
const PUBLIC_KEY = { key_id: "3380204578043523366", key: "3p7bfXt9wbTTW2HC7OQ1Nz+DQ8hbeGdNrfx+FG+IK08=" }
const SEALBYTES = 48

// What is wrong with the sealed value of a write, or null: GitHub refuses what isn't sealed to the key it gave.
function unsealed(entry, body) {
  const box = body[entry.sealed.field]
  if (body.key_id !== PUBLIC_KEY.key_id) return "key_id is not the ID of the public key this was to be sealed to"
  if (typeof box !== "string" || box.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(box)) return entry.sealed.field + " is not base64"
  const bytes = (box.length / 4) * 3 - (box.endsWith("==") ? 2 : box.endsWith("=") ? 1 : 0)
  return bytes < SEALBYTES ? entry.sealed.field + " is shorter than a sealed box" : null
}

// How many parameters a template has: of two templates that fit a path, the one with fewer is the path's.
const looseness = (template) => (template.match(/\{/g) ?? []).length

// The generated type a request is for, and how: its item, its collection, or an operation at a path of its own. Of
// the templates that fit the path and take the method, the one with the fewest parameters.
function routed(method, parts) {
  let best = null
  const all = generatedTypes()
  for (const [type, entry] of Object.entries(all)) {
    const read = opParts(entry.ops.read).path
    const create = opParts(entry.ops.create)
    const methods = Object.values(entry.ops).map((text) => opParts(text)).filter((op) => op.path === read).map((op) => op.method)
    const at = methods.includes(method) || (entry.kind !== "collection" && create.method === method) ? matched(read, parts) : null
    const within = entry.kind === "collection" && (method === "GET" || method === create.method) ? matched(create.path, parts) : null
    // A list that isn't at the path a create posts to: what is kept under its parameters.
    const list = entry.ops.list === undefined ? null : opParts(entry.ops.list).path
    const listing = list !== null && method === "GET" && list !== create.path && list !== read ? matched(list, parts) : null
    // A create of what isn't a collection's at a path of its own (a ref made at /git/refs and read at /git/ref/x).
    const acts = []
    for (const name of ["create", "update", "delete"]) {
      if (entry.ops[name] === undefined || (name === "create" && entry.kind === "collection")) continue
      const op = opParts(entry.ops[name])
      if (op.path === read || op.method !== method) continue
      const values = matched(op.path, parts)
      if (values !== null) acts.push([values, op.path, name])
    }
    for (const [values, template, how] of [[at, read, "at"], [within ?? listing, within !== null ? create.path : list, "within"], ...acts]) {
      if (values === null) continue
      const rank = looseness(template) * 2 + (how === "at" ? 0 : 1)
      if (best === null || rank < best.rank) best = { type, entry, at: how === "at" ? values : null, within: how === "within" ? values : null, act: ["create", "update", "delete"].includes(how) ? { name: how, values } : null, rank }
    }
  }
  return best
}

// The key a generated item is kept under: the path's parameters other than its own ID, then its own ID.
function keyed(entry, values) {
  const scope = Object.entries(values).filter(([param]) => param !== entry.own).map(([, value]) => value).join("/")
  return entry.kind === "collection" ? scope + "/" + values[entry.own] : scope
}

// A page of a list, as GitHub pages one: by page and per_page, the list itself, or the one list a record holds.
function paged(state, request, entry, items) {
  const size = Number(request.query.per_page ?? 30)
  const page = Number(request.query.page ?? 1)
  const shownItems = items.slice((page - 1) * size, page * size)
  return answer(200, entry.listField === undefined ? shownItems : { total_count: items.length, [entry.listField]: shownItems }, state)
}

function generated(request, state, parts) {
  if (request.method === "GET" && Object.values(generatedTypes()).some((entry) => entry.sealed !== undefined && matched(opParts(entry.sealed.key).path, parts) !== null)) {
    return answer(200, PUBLIC_KEY, state)
  }
  const route = routed(request.method, parts)
  if (route === null) return null
  const { type, entry, at, within, act } = route
  const body = plainItem(request.body) ? request.body : {}
  if (entry.sealed !== undefined && request.method !== "GET" && request.method !== "DELETE" && (body[entry.sealed.field] !== undefined || body.key_id !== undefined)) {
    const wrong = unsealed(entry, body)
    if (wrong !== null) return invalid(state, type, "invalid", wrong)
  }
  const items = state.generated ?? {}
  const kept = items[type] ?? {}
  const keep = (next) => ({ ...state, generated: { ...items, [type]: next } })
  const create = opParts(entry.ops.create)
  // A write of the item that is its one field (a repository's topics, { names }) is that field.
  const given = entry.root !== undefined && request.method !== "GET" && request.method !== "DELETE" ? { [entry.root]: request.body } : body
  const answered = (item) => (entry.answerRoot !== undefined ? item[entry.answerRoot] ?? null : shown(entry, item))
  if (act !== null) {
    const key = keyed(entry, act.values)
    const found = kept[key]
    if (act.name === "delete") {
      if (found === undefined) return missing(state)
      return answer(204, null, keep(without(kept, key)))
    }
    const made = { ...(found ?? filled(entry, {}, key, act.values)), ...given }
    return answer(found === undefined ? 201 : 200, answered(made), keep({ ...kept, [key]: made }))
  }
  if (at !== null) {
    const key = keyed(entry, at)
    const found = kept[key]
    if (request.method === "GET") {
      const item = found ?? (entry.kind === "setting" ? filled(entry, {}, key, at) : undefined)
      if (item === undefined) return missing(state)
      return answer(200, answered(item), state)
    }
    if (request.method === "DELETE" && entry.ops.delete !== undefined && opParts(entry.ops.delete).method === "DELETE") {
      if (found === undefined) return missing(state)
      return answer(204, null, keep(without(kept, key)))
    }
    const changes = (entry.ops.update !== undefined && opParts(entry.ops.update).method === request.method) || (entry.kind !== "collection" && create.method === request.method) || (entry.ops.delete !== undefined && opParts(entry.ops.delete).method === request.method)
    if (changes) {
      if (found === undefined && entry.kind === "collection") return missing(state)
      const before = found ?? filled(entry, {}, key, at)
      // An update keeps what it doesn't send: the driver sends what an update takes, and GitHub keeps the rest.
      const made = { ...before, ...given }
      return answer(found === undefined ? 201 : 200, answered(made), keep({ ...kept, [key]: made }))
    }
    return null
  }
  if (within !== null) {
    const prefix = Object.values(within).join("/") + "/"
    if (request.method === "GET") {
      const listed = Object.entries(kept)
        .filter(([key]) => key.startsWith(prefix))
        .map(([, item]) => shown(entry, item))
        .filter((item) => Object.entries(request.query).every(([name, value]) => ["page", "per_page", "state", "direction", "sort"].includes(name) || item[name] === undefined || String(item[name]) === value))
      return paged(state, request, entry, listed)
    }
    if (request.method === create.method) {
      // What tells items apart is compared as the body has it: GitHub refuses a second one (422 already_exists).
      const told = entry.identity === null ? [] : entry.identity.map((field) => (typeof field === "string" ? field : field.body))
      if (told.length > 0 && Object.entries(kept).some(([key, item]) => key.startsWith(prefix) && told.every((field) => JSON.stringify(valueAt(item, field)) === JSON.stringify(valueAt(body, field))))) {
        return invalid(state, type, "already_exists", told.join(", ") + " already exists")
      }
      const next = (state.next ?? 0) + 1
      // An ID the program names, one GitHub makes of a field (a team's slug of its name), or a number.
      const id = entry.named ? body[entry.idField] : entry.fills?.[entry.idField] !== undefined ? templated(entry.fills[entry.idField], body) : next
      if (id === undefined || id === null) return invalid(state, type, "missing_field", entry.idField + " is missing")
      if (kept[prefix + id] !== undefined) return invalid(state, type, "already_exists", id + " already exists")
      const made = { ...filled(entry, body, id, within), [entry.idField]: id }
      return answer(201, answered(made), { ...keep({ ...kept, [prefix + id]: made }), next })
    }
  }
  return null
}
