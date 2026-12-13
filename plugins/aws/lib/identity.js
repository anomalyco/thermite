// Who this machine's credentials are, and where they land: the manifest's auth.whoami. The engine compares the
// account it answers with the instance's account (E_WRONG_ACCOUNT), and pins it on a stage's first deploy when the
// program leaves it out.
//
// Each candidate of the chain (lib/credentials.js) is asked STS GetCallerIdentity in turn. One that lands in another
// account than the instance names is passed over and listed in "tried"; the first that lands there is the answer.
// With no account in the config the first candidate that works is.

import { assume, candidates, coded } from "./credentials.js"
import { sign } from "./sigv4.js"

async function whoIs(region, credentials, endpointOf, tagOf) {
  const { base } = endpointOf({ k: "sts", e: "sts", id: "STS" }, region)
  const url = base + "/"
  const body = "Action=GetCallerIdentity&Version=2011-06-15"
  const headers = await sign({ method: "POST", url, headers: { "content-type": "application/x-www-form-urlencoded; charset=utf-8", accept: "application/json" }, body }, credentials, { region, service: "sts" })
  const response = await fetch(url, { method: "POST", headers, body })
  const text = await response.text()
  if (!response.ok) {
    let code = "HTTP" + response.status
    let message = text.slice(0, 200)
    try {
      const error = JSON.parse(text).Error
      code = error.Code
      message = error.Message
    } catch {
      // Not JSON.
    }
    return { error: { code, message, tag: tagOf(code, response.status).tag } }
  }
  const result = JSON.parse(text).GetCallerIdentityResponse.GetCallerIdentityResult
  return { account: result.Account, arn: result.Arn, userId: result.UserId }
}

export async function selectIdentity(config, endpointOf, tagOf) {
  const region = config.region ?? "us-east-1"
  const signerOf = (credentials) => async (request, service) => sign(request, credentials, { region, service })
  const tried = []
  const wanted = typeof config.account === "string" && config.account !== "" ? config.account : null
  let landed = null
  for (const candidate of await candidates(config, signerOf)) {
    // A profile whose config says it lands elsewhere is passed over without a call.
    if (wanted !== null && candidate.account !== null && candidate.account !== wanted && config.role === undefined) {
      tried.push({ step: candidate.via, outcome: "elsewhere", detail: "account " + candidate.account })
      continue
    }
    let credentials
    try {
      credentials = await candidate.get()
    } catch (error) {
      if (error.code !== undefined) {
        tried.push({ step: candidate.via, outcome: "broken", detail: error.message })
        throw Object.assign(error, { tried })
      }
      throw error
    }
    if (credentials === null) continue
    let via = candidate.via
    if (typeof config.role === "string" && config.role !== "") {
      credentials = await assume(region, credentials, config.role, { externalId: config.externalId, sessionName: "thermite", signerOf })
      via += " assuming " + config.role
    }
    const who = await whoIs(region, credentials, endpointOf, tagOf)
    if (who.error !== undefined) {
      if (who.error.tag === "aws.AccessDenied") {
        tried.push({ step: via, outcome: "broken", detail: who.error.code + ": " + who.error.message })
        throw Object.assign(coded("E_CREDENTIALS_REJECTED", "AWS refused the credentials of " + via + ": " + who.error.code + " " + who.error.message, "renew them where they come from: aws sso login for a profile that uses IAM Identity Center, new keys for static ones"), { tried })
      }
      throw Object.assign(new Error("STS answered GetCallerIdentity with " + who.error.code + ": " + who.error.message), { tag: "aws.Unavailable", transient: true })
    }
    if (wanted !== null && who.account !== wanted) {
      tried.push({ step: via, outcome: "elsewhere", detail: "account " + who.account + " as " + who.arn })
      landed ??= { account: who.account, principal: who.arn, via }
      continue
    }
    tried.push({ step: via, outcome: "reaches", detail: "account " + who.account + " as " + who.arn })
    return { identity: { account: who.account, principal: who.arn, via, tried }, credentials }
  }
  if (landed !== null) return { identity: { ...landed, tried }, credentials: null }
  throw Object.assign(
    coded(
      "E_NO_CREDENTIALS",
      "there are no AWS credentials on this machine" + (wanted !== null ? " that reach account " + wanted : "") + (tried.length > 0 ? ": tried " + tried.map((step) => step.step + " (" + step.outcome + ")").join(", ") : ": no environment variables, no profile"),
      "set AWS_PROFILE to a profile of ~/.aws/config that reaches the account, and log in with aws sso login when it uses IAM Identity Center",
    ),
    { tried },
  )
}
