// The plugin's credential chain (design.md, section 7): where this machine's AWS credentials are, in the order the
// AWS SDKs look, and which of them reaches the instance's target. Nothing of it is in the binary.
//
//   1. the instance's config: accessKeyId and secretAccessKey (a handle), and sessionToken
//   2. the environment: AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_SESSION_TOKEN
//   3. a web identity: AWS_WEB_IDENTITY_TOKEN_FILE and AWS_ROLE_ARN (CI's OIDC), through STS
//   4. the profile AWS_PROFILE names, from ~/.aws/config and ~/.aws/credentials
//   5. with an account in the config, every profile whose account is that one: the credential follows the target
//   6. the profile "default"
//   7. a container's credentials (AWS_CONTAINER_CREDENTIALS_RELATIVE_URI or _FULL_URI)
//
// A profile is static keys, an IAM Identity Center (SSO) login, a role assumed from another profile, a web identity
// or a credential_process. An SSO login is the token the AWS CLI keeps in ~/.aws/sso/cache after `aws sso login`,
// exchanged at the SSO portal for the role's credentials. thermite never logs in: a login that expired is
// E_LOGIN_REQUIRED, with the command that renews it.
//
// The chain offers candidates in that order. One that doesn't exist is passed over, one that lands in another
// account than the target is passed over and listed, one that exists and is broken stops the run. With "role" in the
// config the first candidate that works is the one that assumes it.
//
// Secrets stay handles: a secret access key and a session token come sealed from the environment, from STS, from the
// SSO portal, from the lines of the shared files that hold them and from what a credential_process prints, an SSO
// login's token from its file, and they are kept between calls in a cache of files that hold one secret each, read
// back sealed. None of them ever enters this VM as text.

import { hex } from "./sigv4.js"

const encoder = new TextEncoder()
// Credentials are renewed this long before they expire.
const MARGIN_MS = 5 * 60_000
// How long assumed credentials live.
const SESSION_SECONDS = 3600

export function coded(code, message, fix) {
  return Object.assign(new Error(message), { code, fix })
}

const home = () => env.get("HOME") ?? env.get("USERPROFILE") ?? ""
const configFile = () => env.get("AWS_CONFIG_FILE") ?? home() + "/.aws/config"
const credentialsFile = () => env.get("AWS_SHARED_CREDENTIALS_FILE") ?? home() + "/.aws/credentials"
const cacheDir = () => (env.get("XDG_CACHE_HOME") ?? home() + "/.cache") + "/thermite/aws"

// The lines of the shared files that hold a secret, whose values come into this VM as handles: a profile may keep
// static keys in either file.
const SECRET_LINES = /^[ \t]*aws_(?:secret_access_key|session_token|security_token)[ \t]*=[ \t]*(.*?)[ \t]*$/gim

// A file's text, or null when it isn't there or can't be read. "options" are fs.read's: { seal } has its secrets come
// back as handles.
async function readText(path, options = "utf8") {
  try {
    if ((await fs.stat(path)) === null) return null
    return await fs.read(path, options)
  } catch {
    return null
  }
}

// An INI file as AWS's shared files write it: { section: { key: value } }. A value that is a nested block (an
// indented line under "key =") is kept as text.
export function parseIni(text) {
  const out = {}
  let section = null
  let nestedKey = null
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^\s*[#;].*$/, "")
    if (line.trim() === "") continue
    const header = /^\s*\[([^\]]+)\]\s*$/.exec(line)
    if (header) {
      section = header[1].trim()
      out[section] ??= {}
      nestedKey = null
      continue
    }
    if (section === null) continue
    if (/^\s+/.test(raw) && nestedKey !== null) {
      out[section][nestedKey] += (out[section][nestedKey] === "" ? "" : "\n") + line.trim()
      continue
    }
    const at = line.indexOf("=")
    if (at < 0) continue
    const key = line.slice(0, at).trim().toLowerCase()
    out[section][key] = line.slice(at + 1).trim()
    nestedKey = out[section][key] === "" ? key : null
  }
  return out
}

// Every profile of the shared files, by name: the config file's [profile x] and [default], with the credentials
// file's [x] over them, and the sso-session sections apart.
export async function profiles() {
  const config = parseIni((await readText(configFile(), { seal: SECRET_LINES })) ?? "")
  const credentials = parseIni((await readText(credentialsFile(), { seal: SECRET_LINES })) ?? "")
  const out = {}
  const sessions = {}
  const order = []
  for (const [section, values] of Object.entries(config)) {
    if (section.startsWith("sso-session ")) {
      sessions[section.slice(12).trim()] = values
      continue
    }
    const name = section === "default" ? "default" : section.startsWith("profile ") ? section.slice(8).trim() : null
    if (name === null) continue
    out[name] = { ...values }
    order.push(name)
  }
  for (const [name, values] of Object.entries(credentials)) {
    if (out[name] === undefined) order.push(name)
    out[name] = { ...(out[name] ?? {}), ...values }
  }
  return { profiles: out, sessions, order }
}

// The account a profile lands in, when its config says so without a call.
export function profileAccount(profile) {
  if (profile.sso_account_id !== undefined) return profile.sso_account_id
  const role = /^arn:aws[a-z-]*:iam::(\d{12}):/.exec(profile.role_arn ?? "")
  return role === null ? null : role[1]
}

// ---- the cache -----------------------------------------------------------------------------------------------------

async function cacheKey(parts) {
  return hex(await crypto.subtle.digest("SHA-256", parts.join("\0"))).slice(0, 40)
}

// Credentials kept between calls, each secret in a file of its own, so that it is read back as a handle.
async function cached(parts) {
  const base = cacheDir() + "/" + (await cacheKey(parts))
  const meta = await readText(base + ".json")
  if (meta === null) return null
  let parsed
  try {
    parsed = JSON.parse(meta)
  } catch {
    return null
  }
  if (typeof parsed.expiration !== "number" || parsed.expiration - MARGIN_MS < Date.now()) return null
  try {
    const secretAccessKey = await fs.read(base + ".secret", { secret: true })
    const sessionToken = parsed.hasToken ? await fs.read(base + ".token", { secret: true }) : undefined
    return { accessKeyId: parsed.accessKeyId, secretAccessKey, sessionToken, expiration: parsed.expiration, account: parsed.account ?? null }
  } catch {
    return null
  }
}

async function keep(parts, credentials) {
  try {
    const base = cacheDir() + "/" + (await cacheKey(parts))
    await fs.write(base + ".secret", credentials.secretAccessKey, { mode: 0o600 })
    if (credentials.sessionToken !== undefined) await fs.write(base + ".token", credentials.sessionToken, { mode: 0o600 })
    await fs.write(base + ".json", JSON.stringify({ accessKeyId: credentials.accessKeyId, expiration: credentials.expiration, hasToken: credentials.sessionToken !== undefined, account: credentials.account ?? null }), { mode: 0o600 })
  } catch {
    // A cache that can't be written is only slower.
  }
}

// ---- STS and the SSO portal ----------------------------------------------------------------------------------------

const stsEndpoint = (region) => (env.get("AWS_ENDPOINT_URL_STS") ?? env.get("AWS_ENDPOINT_URL") ?? "https://sts." + region + ".amazonaws.com").replace(/\/+$/, "")

function form(params) {
  return Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([name, value]) => encodeURIComponent(name) + "=" + encodeURIComponent(String(value)))
    .join("&")
}

// STS's answer with its credentials sealed. "signer" signs the request, or null for one STS takes unsigned.
async function stsCredentials(region, action, params, signer) {
  const url = stsEndpoint(region) + "/"
  const body = form({ Action: action, Version: "2011-06-15", ...params })
  let headers = { "content-type": "application/x-www-form-urlencoded; charset=utf-8", accept: "application/json" }
  if (signer !== null) headers = await signer({ method: "POST", url, headers, body }, "sts")
  const path = "$." + action + "Response." + action + "Result.Credentials."
  const response = await fetch(url, { method: "POST", headers, body, seal: [path + "SecretAccessKey", path + "SessionToken"] })
  const text = await response.text()
  let parsed = null
  try {
    parsed = JSON.parse(text)
  } catch {
    // Not JSON: what the status says is all there is.
  }
  if (!response.ok) {
    const error = parsed?.Error ?? {}
    const failure = new Error("STS answered " + action + " with " + response.status + " " + (error.Code ?? "") + ": " + (error.Message ?? text.slice(0, 200)))
    failure.status = response.status
    failure.awsCode = error.Code
    throw failure
  }
  const result = parsed[action + "Response"][action + "Result"]
  const made = result.Credentials
  const expiration = typeof made.Expiration === "number" ? made.Expiration * 1000 : Date.parse(made.Expiration)
  return { accessKeyId: made.AccessKeyId, secretAccessKey: made.SecretAccessKey, sessionToken: made.SessionToken, expiration, arn: result.AssumedRoleUser?.Arn ?? null }
}

// The SSO login's token, as `aws sso login` keeps it: the file is named after the session's name, or after the
// start URL of a profile without a session.
async function ssoToken(profile, sessions, name) {
  const sessionName = profile.sso_session
  const session = sessionName === undefined ? null : sessions[sessionName]
  if (sessionName !== undefined && session === undefined) {
    throw coded("E_NO_CREDENTIALS", "profile " + name + " names the sso-session " + sessionName + ", which " + configFile() + " doesn't have", "add [sso-session " + sessionName + "] to " + configFile())
  }
  const startUrl = session?.sso_start_url ?? profile.sso_start_url
  const region = session?.sso_region ?? profile.sso_region
  const keyed = sessionName ?? startUrl
  const file = home() + "/.aws/sso/cache/" + hex(await crypto.subtle.digest("SHA-1", keyed)) + ".json"
  const login = sessionName !== undefined ? "aws sso login --sso-session " + sessionName : "aws sso login --profile " + name
  if ((await fs.stat(file).catch(() => null)) === null) {
    throw coded("E_LOGIN_REQUIRED", "profile " + name + " signs in with IAM Identity Center, and there is no login: " + file + " doesn't exist", "ask the user to run: " + login)
  }
  // The token comes in sealed, a handle that goes into the portal's header, and the time it expires as text.
  let token
  try {
    token = JSON.parse(await fs.read(file, { seal: ["$.accessToken"] }))
  } catch {
    throw coded("E_LOGIN_REQUIRED", "the SSO login in " + file + " can't be read", "ask the user to run: " + login)
  }
  if (typeof token.accessToken !== "string" || Date.parse(token.expiresAt) - 60_000 < Date.now()) {
    throw coded("E_LOGIN_REQUIRED", "the IAM Identity Center login of profile " + name + " expired at " + token.expiresAt, "ask the user to run: " + login)
  }
  return { accessToken: token.accessToken, region: region ?? token.region, startUrl, login, expiresAt: Date.parse(token.expiresAt) }
}

async function ssoCredentials(profile, sessions, name) {
  const parts = ["sso", profile.sso_session ?? profile.sso_start_url, profile.sso_account_id, profile.sso_role_name]
  const found = await cached(parts)
  if (found !== null) return found
  const login = await ssoToken(profile, sessions, name)
  const base = (env.get("AWS_ENDPOINT_URL_SSO") ?? "https://portal.sso." + login.region + ".amazonaws.com").replace(/\/+$/, "")
  const url = base + "/federation/credentials?role_name=" + encodeURIComponent(profile.sso_role_name) + "&account_id=" + encodeURIComponent(profile.sso_account_id)
  const response = await fetch(url, { headers: { "x-amz-sso_bearer_token": login.accessToken }, seal: ["$.roleCredentials.secretAccessKey", "$.roleCredentials.sessionToken"] })
  const text = await response.text()
  if (response.status === 401 || response.status === 403) {
    throw coded("E_LOGIN_REQUIRED", "the SSO portal refused the login of profile " + name + " (" + response.status + "): it expired or was revoked, or the role " + profile.sso_role_name + " isn't the user's in account " + profile.sso_account_id, "ask the user to run: " + login.login)
  }
  if (!response.ok) throw Object.assign(new Error("the SSO portal answered " + response.status + ": " + text.slice(0, 200)), { transient: response.status >= 500 })
  const role = JSON.parse(text).roleCredentials
  const credentials = { accessKeyId: role.accessKeyId, secretAccessKey: role.secretAccessKey, sessionToken: role.sessionToken, expiration: role.expiration, account: profile.sso_account_id }
  await keep(parts, credentials)
  return credentials
}

// ---- the sources ---------------------------------------------------------------------------------------------------

async function webIdentity(region, roleArn, tokenFile, sessionName) {
  const parts = ["web", roleArn, tokenFile]
  const found = await cached(parts)
  if (found !== null) return found
  const token = await fs.read(tokenFile, { secret: true })
  const made = await stsCredentials(region, "AssumeRoleWithWebIdentity", { RoleArn: roleArn, RoleSessionName: sessionName ?? "thermite", WebIdentityToken: token, DurationSeconds: SESSION_SECONDS }, null)
  const account = /^arn:aws[a-z-]*:iam::(\d{12}):/.exec(roleArn)?.[1] ?? null
  const credentials = { ...made, account }
  await keep(parts, credentials)
  return credentials
}

// Credentials that assume a role, signed with the ones given.
export async function assume(region, base, roleArn, { externalId, sessionName, signerOf } = {}) {
  const parts = ["role", base.accessKeyId, roleArn, externalId ?? ""]
  const found = await cached(parts)
  if (found !== null) return found
  const made = await stsCredentials(region, "AssumeRole", { RoleArn: roleArn, RoleSessionName: sessionName ?? "thermite", DurationSeconds: SESSION_SECONDS, ExternalId: externalId }, signerOf(base))
  const account = /^arn:aws[a-z-]*:iam::(\d{12}):/.exec(roleArn)?.[1] ?? null
  const credentials = { ...made, account }
  await keep(parts, credentials)
  return credentials
}

// A credential_process: a shell's command line, as the AWS CLI runs it, that prints the credentials as JSON, the secret
// access key and the session token sealed as it prints them. `aws configure export-credentials --profile <name>` is
// one: it prints what the AWS CLI's own resolution finds for a profile, whatever the profile is.
async function processCredentials(command, name) {
  const fix = "run it by hand and fix what it says"
  let ran
  try {
    ran = await process.exec(["sh", "-c", command], { env: { PATH: env.get("PATH") ?? "/usr/bin:/bin", HOME: home() }, seal: ["$.SecretAccessKey", "$.SessionToken"] })
  } catch (error) {
    // What it printed isn't JSON, or is more than can be sealed: none of it comes in.
    throw coded("E_CREDENTIALS_REJECTED", "the credential_process of profile " + name + " didn't print credentials: " + error.message, fix)
  }
  if (ran.code !== 0) throw coded("E_CREDENTIALS_REJECTED", "the credential_process of profile " + name + " failed with " + ran.code + ": " + String(ran.stderr).slice(0, 300), fix)
  let made
  try {
    made = JSON.parse(ran.stdout)
  } catch {
    made = null
  }
  if (made?.Version !== 1 || typeof made.AccessKeyId !== "string" || typeof made.SecretAccessKey !== "string") {
    throw coded("E_CREDENTIALS_REJECTED", "the credential_process of profile " + name + " didn't print credentials: JSON with Version 1, AccessKeyId and SecretAccessKey", fix)
  }
  return { accessKeyId: made.AccessKeyId, secretAccessKey: made.SecretAccessKey, sessionToken: made.SessionToken, expiration: made.Expiration === undefined ? null : Date.parse(made.Expiration) }
}

// A profile's credentials, following source_profile as the SDKs do.
async function fromProfile(region, all, name, signerOf, depth = 0) {
  const profile = all.profiles[name]
  if (profile === undefined) return null
  if (depth > 4) throw coded("E_NO_CREDENTIALS", "profile " + name + " is part of a loop of source_profile", "make its source_profile end at a profile with credentials")
  if (profile.role_arn !== undefined && (profile.source_profile !== undefined || profile.credential_source !== undefined)) {
    let base
    if (profile.source_profile !== undefined && profile.source_profile !== name) base = await fromProfile(region, all, profile.source_profile, signerOf, depth + 1)
    else if (profile.source_profile === name) base = await staticKeys(profile, name)
    else base = await fromEnvironment()
    if (base === null) throw coded("E_NO_CREDENTIALS", "profile " + name + " assumes " + profile.role_arn + " with credentials it can't find", "check its source_profile or credential_source")
    return assume(region, base, profile.role_arn, { externalId: profile.external_id, sessionName: profile.role_session_name, signerOf })
  }
  if (profile.role_arn !== undefined && profile.web_identity_token_file !== undefined) return webIdentity(region, profile.role_arn, profile.web_identity_token_file, profile.role_session_name)
  if (profile.sso_account_id !== undefined && profile.sso_role_name !== undefined) return ssoCredentials(profile, all.sessions, name)
  if (profile.credential_process !== undefined) return processCredentials(profile.credential_process, name)
  return staticKeys(profile, name)
}

async function staticKeys(profile, name) {
  if (profile.aws_access_key_id === undefined || profile.aws_secret_access_key === undefined) return null
  return { accessKeyId: profile.aws_access_key_id, secretAccessKey: profile.aws_secret_access_key, sessionToken: profile.aws_session_token, expiration: null, via: "profile " + name }
}

async function fromEnvironment() {
  const accessKeyId = env.get("AWS_ACCESS_KEY_ID")
  const secretAccessKey = env.get("AWS_SECRET_ACCESS_KEY", { secret: true })
  if (accessKeyId === undefined || accessKeyId === "" || secretAccessKey === undefined) return null
  return { accessKeyId, secretAccessKey, sessionToken: env.get("AWS_SESSION_TOKEN", { secret: true }), expiration: null }
}

async function fromContainer() {
  const relative = env.get("AWS_CONTAINER_CREDENTIALS_RELATIVE_URI")
  const full = env.get("AWS_CONTAINER_CREDENTIALS_FULL_URI")
  if (relative === undefined && full === undefined) return null
  const url = relative !== undefined ? "http://169.254.170.2" + relative : full
  const tokenFile = env.get("AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE")
  const token = tokenFile !== undefined ? await fs.read(tokenFile, { secret: true }) : env.get("AWS_CONTAINER_AUTHORIZATION_TOKEN", { secret: true })
  const response = await fetch(url, { headers: token === undefined ? {} : { authorization: token }, seal: ["$.SecretAccessKey", "$.Token"] })
  if (!response.ok) throw coded("E_CREDENTIALS_REJECTED", "the container's credentials endpoint answered " + response.status, "check the task's role")
  const made = await response.json()
  return { accessKeyId: made.AccessKeyId, secretAccessKey: made.SecretAccessKey, sessionToken: made.Token, expiration: Date.parse(made.Expiration) }
}

// The candidates of the chain, in order, each a function that resolves with credentials, or with null when the
// source isn't there. "account" is what the candidate lands in when its config says so without a call.
export async function candidates(config, signerOf) {
  const region = config.region
  const out = []
  if (typeof config.secretAccessKey === "string" && config.secretAccessKey !== "" && typeof config.accessKeyId === "string") {
    out.push({ via: "config accessKeyId", account: null, get: async () => ({ accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey, sessionToken: config.sessionToken, expiration: null }) })
  }
  out.push({ via: "env AWS_ACCESS_KEY_ID", account: null, get: fromEnvironment })
  const roleArn = env.get("AWS_ROLE_ARN")
  const tokenFile = env.get("AWS_WEB_IDENTITY_TOKEN_FILE")
  if (roleArn !== undefined && tokenFile !== undefined) {
    out.push({ via: "env AWS_WEB_IDENTITY_TOKEN_FILE", account: /^arn:aws[a-z-]*:iam::(\d{12}):/.exec(roleArn)?.[1] ?? null, get: () => webIdentity(region, roleArn, tokenFile, env.get("AWS_ROLE_SESSION_NAME")) })
  }
  const all = await profiles()
  const named = env.get("AWS_PROFILE") ?? env.get("AWS_DEFAULT_PROFILE")
  const tried = new Set()
  const profileCandidate = (name, why) => {
    tried.add(name)
    out.push({ via: why, profile: name, account: profileAccount(all.profiles[name] ?? {}), get: () => fromProfile(region, all, name, signerOf) })
  }
  if (named !== undefined && named !== "") {
    if (all.profiles[named] === undefined) {
      throw coded("E_NO_CREDENTIALS", "AWS_PROFILE names the profile " + named + ", which " + configFile() + " and " + credentialsFile() + " don't have", "set AWS_PROFILE to a profile of " + configFile() + ", or unset it")
    }
    profileCandidate(named, "profile " + named + " (AWS_PROFILE)")
  }
  // The credential follows the target: a profile that lands in the declared account.
  if (typeof config.account === "string" && config.account !== "" && config.role === undefined) {
    for (const name of all.order) {
      if (!tried.has(name) && profileAccount(all.profiles[name]) === config.account) profileCandidate(name, "profile " + name + " (its account is " + config.account + ")")
    }
  }
  if (all.profiles.default !== undefined && !tried.has("default")) profileCandidate("default", "profile default")
  out.push({ via: "container credentials", account: null, get: fromContainer })
  return out
}
