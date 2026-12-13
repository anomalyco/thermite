// AWS's APIs as the driver reaches them: where a service answers, the request signed with SigV4, retries, and every
// failure as an error the engine can act on. What a request holds is lib/smithy.js's, from a service's model.
//
// A service is the factory's compiled spec of it (types.json, driver.service): { k: its key, p: its protocol, e: the
// endpoint prefix, g: the signing name, v: the API version, t: the JSON target prefix, gl: a global endpoint and gr
// the region it is signed in, ns: the XML namespace, id: what AWS_ENDPOINT_URL_<id> overrides }.

import { coded } from "./credentials.js"
import { selectIdentity } from "./identity.js"
import { sign } from "./sigv4.js"
import { parseXml, plainOf } from "./xml.js"

// How often one request is sent before its failure is the answer, and the waits between.
const MAX_ATTEMPTS = 6
const BACKOFF_MS = 300
const MAX_WAIT_MS = 20_000
// How long a throttled request is sent again for, and the waits between: some limits are a request each 30 seconds
// for the whole account (API Gateway's DeleteRestApi), which a few deletes at once wait minutes for.
const THROTTLED_FOR_MS = 300_000
const THROTTLED_BACKOFF_MS = 1_000
const THROTTLED_MAX_WAIT_MS = 30_000

// A failure a type declares: an error with a tag of the plugin's error set ($defaults in types.json). "code" is
// AWS's error code, which a type's data can give a meaning (a read that finds nothing, a delete of what is gone).
export function typed(tag, message, options = {}) {
  return Object.assign(new Error(message), { tag, transient: options.transient === true, awsCode: options.code })
}

export { coded }

// The tag of an AWS error code. Every type declares these.
const THROTTLED = ["Throttling", "ThrottlingException", "ThrottledException", "TooManyRequestsException", "RequestLimitExceeded", "ProvisionedThroughputExceededException", "SlowDown", "RequestThrottled", "RequestThrottledException", "PriorRequestNotComplete", "EC2ThrottledException", "BandwidthLimitExceeded"]
const DENIED = ["AccessDenied", "AccessDeniedException", "UnauthorizedOperation", "AuthorizationError", "AuthorizationErrorException", "UnrecognizedClientException", "InvalidClientTokenId", "SignatureDoesNotMatch", "ExpiredToken", "ExpiredTokenException", "InvalidAccessKeyId", "MissingAuthenticationToken", "IncompleteSignature", "InvalidSignatureException"]
const MISSING = ["NoSuchEntity", "NoSuchEntityException", "ResourceNotFoundException", "NotFoundException", "NoSuchBucket", "NoSuchKey", "NotFound", "NoSuchHostedZone", "AWS.SimpleQueueService.NonExistentQueue", "QueueDoesNotExist", "ParameterNotFound", "RepositoryNotFoundException", "NoSuchBucketPolicy", "NoSuchPublicAccessBlockConfiguration", "NoSuchTagSet", "ServerSideEncryptionConfigurationNotFoundError", "NoSuchLifecycleConfiguration", "NoSuchCORSConfiguration", "NoSuchWebsiteConfiguration", "OwnershipControlsNotFoundError", "ClusterNotFoundException", "SecretNotFound", "TopicNotFound"]
const NOT_FOUND = /^NoSuch|NotFound(Exception|Fault)?$|\.NotFound/
const EXISTS = ["EntityAlreadyExists", "EntityAlreadyExistsException", "ResourceAlreadyExistsException", "AlreadyExistsException", "BucketAlreadyExists", "BucketAlreadyOwnedByYou", "ResourceInUseException", "ParameterAlreadyExists", "RepositoryAlreadyExistsException", "QueueAlreadyExists", "QueueNameExists", "HostedZoneAlreadyExists"]
const CONFLICT = ["ConflictException", "ResourceConflictException", "OperationAbortedException", "ConcurrentModificationException", "DeleteConflict", "DependencyViolation", "BucketNotEmpty", "InvalidChangeBatch", "ResourceConflict"]
const LIMITS = ["LimitExceeded", "LimitExceededException", "ServiceQuotaExceededException", "TooManyBuckets", "ServiceLimitExceeded", "QuotaExceededException"]
const UNAVAILABLE = ["InternalFailure", "InternalError", "ServiceUnavailable", "ServiceUnavailableException", "InternalServerError", "InternalServiceError", "InternalServiceErrorException", "InternalServerException", "ServiceFailure", "ServiceFailureException"]

// "service" is the compiled spec of the service that answered, whose model says which of its errors are throttling
// (th) and which others its SDKs send again (rt).
export function tagOf(code, status, service) {
  if (THROTTLED.includes(code) || status === 429 || service?.th?.includes(code) === true) return { tag: "aws.Throttled", transient: true }
  const found = tagOfRest(code, status)
  return service?.rt?.includes(code) === true ? { ...found, transient: true, retryable: true } : found
}

function tagOfRest(code, status) {
  if (DENIED.includes(code)) return { tag: "aws.AccessDenied" }
  // A code that says so by its shape: EC2's InvalidGatewayID.NotFound and InvalidLaunchTemplateName.NotFoundException,
  // ElastiCache's CacheSubnetGroupNotFoundFault, S3's NoSuchLifecycleConfiguration.
  if (MISSING.includes(code) || NOT_FOUND.test(String(code ?? "")) || status === 404) return { tag: "aws.NotFound" }
  if (EXISTS.includes(code)) return { tag: "aws.AlreadyExists" }
  if (CONFLICT.includes(code) || status === 409) return { tag: "aws.Conflict" }
  if (LIMITS.includes(code)) return { tag: "aws.LimitExceeded" }
  if (UNAVAILABLE.includes(code) || status >= 500) return { tag: "aws.Unavailable", transient: true }
  if (status === 403) return { tag: "aws.AccessDenied" }
  return { tag: "aws.InvalidRequest" }
}

async function pause(attempt, throttled = false) {
  const jitter = crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32
  const [base, most] = throttled ? [THROTTLED_BACKOFF_MS, THROTTLED_MAX_WAIT_MS] : [BACKOFF_MS, MAX_WAIT_MS]
  await time.sleep(Math.min(most, base * 2 ** (attempt - 1)) * (0.5 + jitter))
}

// Where a service answers for a region: AWS_ENDPOINT_URL_<id>, then AWS_ENDPOINT_URL, then AWS's own.
export function endpointOf(service, region) {
  const own = env.get("AWS_ENDPOINT_URL_" + service.id) ?? env.get("AWS_ENDPOINT_URL")
  if (own !== undefined && own !== "") return { base: own.replace(/\/+$/, ""), custom: true }
  if (service.gl !== undefined) return { base: service.gl, custom: false }
  return { base: "https://" + service.e + "." + region + ".amazonaws.com", custom: false }
}

// What a failed answer said: its code and its message, whatever the protocol.
function errorOf(response, text) {
  let code = response.headers.get("x-amzn-errortype")?.split(":")[0] ?? null
  let message = null
  const trimmed = text.trim()
  if (trimmed.startsWith("{")) {
    try {
      const body = JSON.parse(trimmed)
      const error = body.Error ?? body.error ?? body
      code = error.Code ?? error.code ?? error.__type ?? body.__type ?? code
      message = error.Message ?? error.message ?? body.Message ?? body.message ?? null
    } catch {
      // Not JSON after all.
    }
  } else if (trimmed.startsWith("<")) {
    try {
      const flat = plainOf(parseXml(trimmed))
      const error = flat?.Error ?? flat?.Errors?.Error ?? flat
      const first = Array.isArray(error) ? error[0] : error
      code = first?.Code ?? code
      message = first?.Message ?? null
    } catch {
      // An error page of something on the way.
    }
  }
  if (typeof code === "string" && code.includes("#")) code = code.slice(code.indexOf("#") + 1)
  return { code: code ?? "HTTP" + response.status, message: message ?? trimmed.slice(0, 300) }
}

// Return only the public identity to the engine. Each fresh driver VM selects
// the actual signing credentials by the same STS check as the plan.
export async function callerIdentity({ config }) {
  const { identity } = await selectIdentity(config, endpointOf, tagOf)
  return identity
}

export async function resolve(config) {
  const { credentials, identity } = await selectIdentity(config, endpointOf, tagOf)
  if (credentials === null) {
    throw coded("E_WRONG_ACCOUNT", "no credentials reached AWS account " + config.account, "choose an AWS profile or role for the target account")
  }
  return { credentials, via: identity.via }
}

// The API for one instance.
export async function connect(config) {
  const region = config.region
  if (typeof region !== "string" || region === "") throw coded("E_CONFIG", "the aws plugin needs a region", "give the plugin { region: \"us-east-1\" }")
  const { credentials, via } = await resolve(config)

  // One request, sent again while AWS says to wait or doesn't answer. "request" is { method, path, query: [[name,
  // value]], headers, body }. Resolves with { response, text }; with { raw: true } the body is left unread.
  async function send(service, op, request, { idempotent = true, raw = false, bucket, seal, unsignedPayload = false, hostPrefix } = {}) {
    const { base, custom } = endpointOf(service, region)
    // An operation whose model puts a prefix before the host (S3 Control's account, IoT SiteWise's "api.") is sent
    // there. An endpoint AWS_ENDPOINT_URL gives is taken as it is, a fake's or a proxy's, as AWS's SDKs take one when
    // told to leave the prefix off (disableHostPrefix).
    let url = (hostPrefix !== undefined && !custom ? base.replace("://", "://" + hostPrefix) : base) + request.path
    // S3 addresses a bucket by its host, unless the endpoint is somebody else's.
    if (service.k === "s3" && bucket !== undefined && !custom && request.path.startsWith("/" + encodeURIComponent(bucket))) {
      url = "https://" + bucket + ".s3." + region + ".amazonaws.com" + (request.path.slice(encodeURIComponent(bucket).length + 1) || "/")
    }
    if (request.query.length > 0) url += (url.includes("?") ? "&" : "?") + request.query.map(([name, value]) => encodeURIComponent(name) + (value === "" ? "" : "=" + encodeURIComponent(value))).join("&")
    const signingRegion = service.gr ?? region
    const started = Date.now()
    for (let attempt = 1; ; attempt++) {
      const headers = await sign({ method: request.method, url, headers: request.headers, body: request.body }, credentials, { region: signingRegion, service: service.g, unsignedPayload })
      let response
      try {
        response = await fetch(url, { method: request.method, headers, body: request.body === "" ? undefined : request.body, ...(seal === undefined ? {} : { seal }) })
      } catch (error) {
        const unanswered = error.name === "TimeoutError" || error instanceof TypeError
        if (!unanswered) throw error
        if (attempt < MAX_ATTEMPTS && idempotent) {
          await pause(attempt)
          continue
        }
        throw typed("aws.Unavailable", service.k + " " + op + " got no answer: " + error.message, { transient: true })
      }
      const text = raw && response.ok ? "" : await response.text()
      if (!response.ok) {
        const { code, message } = errorOf(response, text)
        const { tag, transient, retryable } = tagOf(code, response.status, service)
        // Throttled, waited out for minutes; an error the model says to send again, or one AWS didn't answer a request
        // that may be sent twice with, a few times.
        if (tag === "aws.Throttled" && Date.now() - started < THROTTLED_FOR_MS) {
          await pause(attempt, true)
          continue
        }
        if ((retryable === true || (tag === "aws.Unavailable" && idempotent)) && attempt < MAX_ATTEMPTS) {
          await pause(attempt)
          continue
        }
        throw typed(tag, "AWS " + service.k + " answered " + op + " with " + code + ": " + message, { transient, code })
      }
      return { response, text }
    }
  }

  return { region, account: config.account, via, credentials, send }
}
