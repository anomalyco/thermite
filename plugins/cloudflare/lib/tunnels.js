// Tunnels: a Cloudflare Tunnel, which cloudflared runs beside a service and a hostname is pointed at, and the
// configuration of one that is managed from Cloudflare.

import { coded, typed } from "./api.js"
import { declaredBy, like, plain } from "./shape.js"

// 1013: the account has a tunnel of the name. 1022: the tunnel still has connections from a cloudflared.
const CODES = { 1013: "cloudflare.tunnels.NameTaken", 1022: "cloudflare.tunnels.InUse" }
// 1002: there is no such tunnel, which the API answers where another would answer 404.
const MISSING = { 1002: "cloudflare.NotFound" }

// What the API answers about a tunnel that is a secret: the token cloudflared runs it with, and the credentials
// of a locally-managed one. The host hands them over as handles.
const SEALED = ["$.result.token", "$.result.credentials_file"]

// Where a request goes that no rule takes, unless the program says otherwise.
const NOWHERE = "http_status:404"

const tunnelPath = (api, id, rest = "") => api.inAccount("/cfd_tunnel" + (id === undefined ? "" : "/" + encodeURIComponent(id)) + rest)

// A tunnel that is there, or null: one that was deleted is still reported, with the time it was.
async function tunnelOf(api, id) {
  let tunnel
  try {
    tunnel = await api.request("GET", tunnelPath(api, id), { missing: true, codes: MISSING, seal: SEALED })
  } catch (error) {
    if (error.tag !== "cloudflare.NotFound") throw error
    return null
  }
  return tunnel === null || (tunnel.deleted_at ?? null) !== null ? null : tunnel
}

// The tunnels of the account that have a name.
async function tunnelsNamed(api, name) {
  return (await api.list(tunnelPath(api), { name, is_deleted: false }, { seal: ["$.result[*].token", "$.result[*].credentials_file"] })).filter(
    (tunnel) => tunnel.name === name && (tunnel.deleted_at ?? null) === null,
  )
}

// The address a DNS record points at to send a hostname into the tunnel.
const cnameOf = (id) => id + ".cfargotunnel.com"

// The token cloudflared runs the tunnel with, as a handle: the host keeps its bytes.
async function tokenOf(api, id) {
  return api.request("GET", tunnelPath(api, id, "/token"), { seal: ["$.result"] })
}

const tunnelOutputs = (tunnel, token) => ({
  id: tunnel.id,
  name: tunnel.name,
  cname: cnameOf(tunnel.id),
  token,
  createdAt: tunnel.created_at ?? null,
})

// Observe, then ensure (D23). A tunnel is found again by its name, which an account has once among the tunnels
// that are not deleted.
async function applyTunnel(api, { op, props, prior, physical, recovering }) {
  if (op === "update") {
    let live = await tunnelOf(api, physical)
    if (live === null) throw coded("E_RESOURCE_GONE", "the tunnel " + physical + " that this update expects no longer exists")
    // The name is the program's, or the one the tunnel was made with: a tunnel somebody renamed gets it back.
    const name = props.name ?? (prior !== null && plain(prior.outputs) ? prior.outputs.name : undefined)
    const changed = {}
    if (typeof name === "string" && name !== live.name) changed.name = name
    // A secret can't be compared with what is live: one the program declares is set again.
    if (props.tunnelSecret !== undefined) changed.tunnel_secret = props.tunnelSecret
    if (Object.keys(changed).length > 0) {
      live = { ...live, ...(await api.request("PATCH", tunnelPath(api, physical), { json: changed, codes: CODES, seal: SEALED })) }
    }
    return { physical, outputs: tunnelOutputs(live, await tokenOf(api, physical)) }
  }
  const name = props.name ?? physical
  const there = (await tunnelsNamed(api, name))[0]
  if (there !== undefined && !recovering) {
    throw coded(
      "E_OWNED",
      "the account already has a tunnel named " + name + ", and this stack didn't make it",
      "adopt it with the option adopt: \"" + there.id + "\", or give this tunnel another name",
    )
  }
  const body = { name }
  if (props.configSrc !== undefined) body.config_src = props.configSrc
  if (props.tunnelSecret !== undefined) body.tunnel_secret = props.tunnelSecret
  const tunnel = there ?? (await api.request("POST", tunnelPath(api), { json: body, codes: CODES, seal: SEALED }))
  return { physical: tunnel.id, outputs: tunnelOutputs(tunnel, await tokenOf(api, tunnel.id)) }
}

async function readTunnel(api, { physical }) {
  const tunnel = await tunnelOf(api, physical)
  if (tunnel === null) return null
  const props = { name: tunnel.name, configSrc: tunnel.config_src ?? (tunnel.remote_config === true ? "cloudflare" : "local") }
  return { physical, props, outputs: tunnelOutputs(tunnel, await tokenOf(api, physical)) }
}

// A tunnel that a cloudflared is still connected to is not deleted by the API. The connections are cleaned up
// and the delete is sent once more: a cloudflared that is still running connects again, and then the tunnel
// stays, with what to do about it.
async function destroyTunnel(api, { physical }) {
  if ((await tunnelOf(api, physical)) === null) return
  const remove = () => api.request("DELETE", tunnelPath(api, physical), { missing: true, codes: { ...CODES, ...MISSING }, seal: SEALED })
  try {
    await remove()
  } catch (error) {
    if (error.tag === "cloudflare.NotFound") return
    if (error.tag !== "cloudflare.tunnels.InUse") throw error
    await api.request("DELETE", tunnelPath(api, physical, "/connections"), { missing: true })
    try {
      await remove()
    } catch (again) {
      if (again.tag !== "cloudflare.tunnels.InUse") throw again
      throw typed(again.tag, "the tunnel " + physical + " still has connections: stop the cloudflared that runs it, and run the command again")
    }
  }
}

// ---- cloudflare.tunnels.Config: where the hostnames of a tunnel go ------------------------------------------------

const configPath = (api, id) => tunnelPath(api, id, "/configurations")

// The configuration as the API takes it: the rules, and after them the one that takes what is left.
function configOf(props) {
  const config = { ingress: [...props.ingress, { service: props.catchAll ?? NOWHERE }] }
  if (props.originRequest !== undefined) config.originRequest = props.originRequest
  return { config }
}

// The rules of a configuration that is live, and where what they leave goes: the last rule, when it has neither a
// hostname nor a path.
function rulesOf(config) {
  const ingress = Array.isArray(config.ingress) ? config.ingress : []
  const last = ingress[ingress.length - 1]
  const open = last !== undefined && last.hostname === undefined && last.path === undefined
  return { ingress: open ? ingress.slice(0, -1) : ingress, catchAll: open ? last.service : null }
}

// Observe, then ensure (D23). A tunnel has one configuration, and writing it replaces what was there: a create
// looks first.
async function applyConfig(api, { op, props, recovering }) {
  const id = props.tunnelId
  if ((await tunnelOf(api, id)) === null) {
    if (op === "update") throw coded("E_RESOURCE_GONE", "the tunnel " + id + " whose configuration this update expects no longer exists")
    throw typed("cloudflare.NotFound", "there is no tunnel " + id + " to configure")
  }
  const live = await api.request("GET", configPath(api, id), { missing: true })
  const rules = live === null || !plain(live.config) ? [] : rulesOf(live.config).ingress
  if (op === "update" && (live === null || !plain(live.config) || !Array.isArray(live.config.ingress))) {
    throw coded("E_RESOURCE_GONE", "the configuration of the tunnel " + id + " that this update expects no longer exists")
  }
  if (op === "create" && rules.length > 0 && !recovering) {
    throw coded(
      "E_OWNED",
      "the tunnel " + id + " already has a configuration with " + rules.length + " rule" + (rules.length === 1 ? "" : "s") + ", and this stack didn't write it",
      "adopt it with the option adopt: \"" + id + "\"",
    )
  }
  await api.request("PUT", configPath(api, id), { json: configOf(props) })
  return { physical: id, outputs: {} }
}

async function readConfig(api, input) {
  const id = input.physical
  if ((await tunnelOf(api, id)) === null) return null
  const live = await api.request("GET", configPath(api, id), { missing: true })
  if (live === null || !plain(live.config) || !Array.isArray(live.config.ingress)) return null
  const declared = declaredBy(input)
  const { ingress, catchAll } = rulesOf(live.config)
  const origin = live.config.originRequest ?? {}
  const props = {
    tunnelId: id,
    ingress: declared.ingress === undefined ? ingress : like(declared.ingress, ingress),
    catchAll,
    originRequest: declared.originRequest === undefined ? origin : like(declared.originRequest, origin),
  }
  return { physical: id, props, outputs: {} }
}

// Deleting the configuration leaves the tunnel with no rule: nothing goes through it.
async function destroyConfig(api, { physical }) {
  if ((await tunnelOf(api, physical)) === null) return
  await api.request("DELETE", configPath(api, physical), { missing: true })
}

// tunnels.getTunnel and tunnels.findTunnel: a tunnel of the instance's account, by its name.
export async function tunnelByName(api, args) {
  const tunnel = (await tunnelsNamed(api, args.name))[0]
  if (tunnel === undefined) return null
  return {
    id: tunnel.id,
    name: tunnel.name,
    status: tunnel.status ?? null,
    configSrc: tunnel.config_src ?? (tunnel.remote_config === true ? "cloudflare" : "local"),
    cname: cnameOf(tunnel.id),
  }
}

export const tunnel = { apply: applyTunnel, read: readTunnel, destroy: destroyTunnel }
export const config = { apply: applyConfig, read: readConfig, destroy: destroyConfig }