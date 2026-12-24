# The aws plugin

Use the AWS plugin directly from GitHub. Run `thermite lock` and commit
`thermite.lock`. The plugin stays at the pinned commit until you run
`thermite lock --update`. No separate installation is needed.

```js
const aws = thermite.plugin("github.com/anomalyco/thermite/plugins/aws@dev", { region: "us-east-1", account: "123456789012" })
const role = aws.iam.Role("fn", { assumeRolePolicy: JSON.stringify({ /* ... */ }) })
const fn = aws.lambda.Function("api", { role: role.arn, runtime: "nodejs22.x", handler: "index.handler", code: thermite.asset("./fn") })
```

## Config and credentials

| Field | Class | |
|---|---|---|
| `region` | target | Required. Where every call of the instance lands |
| `account` | target | The account. Left out, it is pinned from the credentials on a stage's first deploy |
| `role` | access | A role to assume with the credentials the chain finds: another account's, CI's |
| `externalId` | access | The external ID the role's trust policy asks for |
| `accessKeyId`, `secretAccessKey`, `sessionToken` | access | Keys in the program, the secret ones as handles. Rarely what you want: use the chain |
| `profile` | machine | Only through `AWS_PROFILE`, never in code |

The credential chain is the plugin's own JavaScript (`lib/credentials.js`), in the order the AWS SDKs look:

1. the instance's `accessKeyId` and `secretAccessKey`;
2. `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and `AWS_SESSION_TOKEN`;
3. a web identity: `AWS_WEB_IDENTITY_TOKEN_FILE` and `AWS_ROLE_ARN` (GitHub Actions' OIDC, EKS), through STS;
4. the profile `AWS_PROFILE` names, from `~/.aws/config` and `~/.aws/credentials`: static keys, an IAM Identity
   Center (SSO) login, a role assumed from another profile (`role_arn` with `source_profile` or
   `credential_source`), a web identity, or a `credential_process`;
5. **with `account` in the config, every profile whose account is that one** (its `sso_account_id`, or its role's):
   the credential follows the target, so `{ account: "123456789012" }` finds the profile of that account without
   `AWS_PROFILE`;
6. the profile `default`;
7. a container's credentials (`AWS_CONTAINER_CREDENTIALS_RELATIVE_URI` or `_FULL_URI`).

- A candidate that doesn't exist is passed over, one whose account is another is passed over and listed (`tried`),
  and one that exists and is broken stops the run: an expired SSO login is `E_LOGIN_REQUIRED` with the command that
  renews it (`aws sso login --sso-session <name>`). thermite never logs in itself.
- An SSO login is the token `aws sso login` keeps in `~/.aws/sso/cache/<sha1 of the session>.json`, exchanged at
  the SSO portal (`GetRoleCredentials`) for the role's credentials. A role is assumed with STS `AssumeRole`.
- A `credential_process` is run as the AWS CLI runs it, and prints the credentials as JSON (`Version` 1).
  `credential_process = aws configure export-credentials --profile <name>` gives what the AWS CLI finds for a profile,
  also for a kind of login the chain doesn't read itself.
- The secret access key and the session token are handles from where they arrive, and never enter the plugin's VM
  as text: `env.get(..., { secret: true })`, the `seal` of the portal's and STS's JSON answers, the `seal` of
  `fs.read` for the lines of the shared files that hold them and for the SSO login's token in its JSON
  (`["$.accessToken"]`), and the `seal` of `process.exec` for what a `credential_process` prints
  (`["$.SecretAccessKey", "$.SessionToken"]`). They are kept between calls in `~/.cache/thermite/aws/`, one secret a
  file (mode 0600), read back sealed, until five minutes before they expire.
- `whoami` (`lib/identity.js`) asks STS `GetCallerIdentity` with each candidate in turn and answers the first that
  lands in the instance's account, with every candidate it tried.
- `AWS_ENDPOINT_URL` and `AWS_ENDPOINT_URL_<SERVICE>` point the plugin at another server, as they do for AWS's SDKs.
  The tests use them.

## How a request is made

- **SigV4 is `lib/sigv4.js`**, over `crypto.subtle`. The secret access key never enters the VM: `importKey` takes
  its handle, and every link of the key chain (`kDate`, `kRegion`, `kService`, `kSigning`) stays a handle, as
  psychoscript-std keeps whatever crypto makes from a secret. Three values made from one are let into the VM, each with
  `seal: false` where it is made, as the request sends them or signs over them: the payload's hash, the canonical
  request's hash (its session token header is a handle) and the signature.
- **The protocols are `lib/smithy.js`**: AWS's six, as its Smithy models describe them: awsJson1_0 and awsJson1_1,
  restJson1, restXml (S3, Route 53, CloudFront), awsQuery (IAM, STS, SNS: asked to answer in JSON) and ec2Query
  (answered in XML, `lib/xml.js`). An operation's input and output are encoded from its compiled shapes, which the
  factory puts into each type's data. For restXml, CloudFront's wrapper-list structures (`Quantity`/`Items` plus
  optional `Enabled`/`CachedMethods`) are normalized from Pulumi's flattened lists before serialization, filling
  the count and moving flattened siblings such as `cachedMethods` under their `AllowedMethods` wrapper.
- **`lib/client.js`** finds the endpoint (global services sign in us-east-1; S3 addresses a bucket by its host; an
  operation whose model gives its host a prefix is sent there, S3 Control's to `<account>.s3-control.<region>`, IoT
  SiteWise's to `api.` and `data.`, from `smithy.api#endpoint`'s `hostPrefix` and the input's host labels, unless
  `AWS_ENDPOINT_URL` gives the endpoint), signs, sends, and makes every failure a tag of the plugin's error set (`$defaults` in `types.json`). It sends a
  request again as AWS's SDKs do, from what each service's model says of its errors (the factory compiles them into
  the service's spec): one AWS throttles (`smithy.api#retryable`'s `throttling`, or HTTP 429, as API Gateway's
  `TooManyRequestsException` says) for up to five minutes, waiting from a second up to half a minute between, with
  jitter, as some limits are one request each 30 seconds for the account (`DeleteRestApi`); one the model marks
  retryable otherwise, or AWS didn't answer, a few times.
- What a request is signed over is what is sent. The payload's hash takes the body's content type
  (`digest({ name, contentType })`), so a handle is hashed as `fetch` writes it into a body of that type: as its bytes
  in AWS's JSON protocols (`application/x-amz-json-1.x`) and in XML, form-encoded in the query protocols, escaped inside a
  string of a restJson1 body (`application/json`). A secret in an `application/x-amz-json` body is a handle whose
  token says how many JSON strings it stands inside (`lib/json.js`), as the standard library doesn't read that type.
  A restJson1 body (`application/json`) is written with `JSON.stringify` alone: the library escapes a handle inside
  one of its strings itself, as that string's content, so its token says only the strings it stands in inside that
  (a JSON document a program made, sent as a string). `tests/aws.rs` sends a secret with a quote, a backslash and a
  tab in API Gateway's `CreateApiKey` to a server of this machine, which gets it once escaped, signed right.

## Cloud Control or the service's API

**Cloud Control API is excluded by policy, for its latency.** Every resource is driven through its own service's
API. Measured in the dev account (Dec 2026), Cloud Control took seconds to over a minute for what the service's own
API does in a fraction of a second: an IAM role 19.6 s to create and 13.2 s to delete against 0.2 s and 0.1 s; an S3
bucket 14.9 s against 0.3 s; a log group 9.3 s against 0.2 s; an SQS queue 64 s and 63 s against 0.2 s and 0.1 s;
an SNS topic's delete 48 s against 0.1 s; a DynamoDB table 20 s against 8.7 s. Nothing in this folder calls it.

CloudFormation's resource schemas are not used either. The facts come from Pulumi's schema of its AWS provider and
the services' Smithy models, below.

## Types

A type is Pulumi's resource of the same name, `aws:<module>/<name>:<Name>` as `aws.<module>.<Name>`: `aws.iam.Role`,
`aws.s3.BucketPolicy`, `aws.lambda.Permission`, at Pulumi's granularity (a bucket's versioning, public access block,
policy and ownership controls are resources of their own). Its props are Pulumi's inputs and its outputs Pulumi's
outputs, in Pulumi's spelling, as far as the type's mapping sends and reads them: an input no operation takes is
not a prop. `thermite schema <type>` prints one.

- **The driver is generated.** `lib/generic.js` runs every type from its data: which operations of the service's
  model make, read, change and delete it, how each member is filled from the props, where each prop and output is in
  an answer, the waiters of the model's `smithy.waiters#waitable` traits, how tags are put and taken off. The
  factory compiles the data from the model, Pulumi's schema and the type's mapping (`docs/factory.md`).
- **The mapping** is the factory's guess (`scripts/factory/providers/aws/match.mjs`) or a typed patch, `ops`, in
  `factory/aws/patches/<resource>.json`, with what found it. The core types' mappings are patches. The guess takes
  the model's resource lifecycle where the service declares one, and else finds the noun's create, read and delete by
  their verbs, in the module's model or its family's (`msk` is Kafka's). Beside them it takes:
  - every `Update`, `Modify`, `Put` or `Set` of the noun as an update, its nested structures filled from Pulumi's
    flat props, a `{ Value }` structure or a list of one where the model wants one;
  - a configuration that is only put (a bucket's logging, an event bus's policy) as a set, deleted by putting it
    empty;
  - a list of them picked by the ID where there is no read of one;
  - tags by the service's `TagResource` and `UntagResource` on the resource's ARN, where its create takes none;
  - a create AWS finishes later: the model's waiters, or else the status the model's enum says is busy (`settle`),
    which a create and an update wait out, and the ones it says are gone;
  - the errors the model says a read or a delete answers when it isn't there, and the ones a create answers while one
    of the same name is still being deleted, which it waits out;
  - a value AWS needs and the program leaves out, from Pulumi's default (a Bedrock agent's version `DRAFT`);
  - a client token the create takes, filled with the engine's nonce (D45).

  A prop Pulumi spells another way than AWS is a typed patch, `coerce`: a codec its sends and reads take (`one`, a
  list of one that AWS holds as one structure; `keyed-<field>`, a list of records AWS holds as a map by that field;
  `wrap-<member>`, a structure AWS holds as a union of that member; `commas`, a list AWS holds as text between commas,
  as Auto Scaling's subnets), or fields of it AWS names otherwise (`{ size: "sizeInGiB" }`). With `at`, the codec
  and the names are a field's inside the prop, on its node of the prop's respelling: GuardDuty's criteria (`keyed-field`
  on `criterions`), a CodePipeline action's `actionTypeId` (`nest-actionTypeId-category,owner,provider,version`),
  Direct Connect's route filter prefixes (`items-cidr`), an ELB rule condition's `Field` (`kind-Field-...`), a
  load balancer's `internal` (`enum-true=internal,false=internet-facing`). Text Pulumi takes where
  AWS takes bytes (a CloudFront function's code) is sent as its UTF-8 and read back as text, and tags CloudFront keeps
  as a structure of `Items` are a map like any other.
- **Replacement is the model's**: a prop no update operation takes replaces the resource. Pulumi's docs saying a
  change "forces a new resource" are taken too.
- **Names.** A resource the program names by `name` (`bucket`, `statementId`, `targetId`) is named by thermite when
  the program leaves it out, after the project, the stage and its ID. The name is known at plan when the program
  gives it.
- **Secrets.** A prop Pulumi marks secret takes a handle or a literal. A value AWS never reads back (an SSM
  parameter's value, a function's code) is compared as the program declares it, never read: an SSM parameter is
  read without decrypting it.
- **Files.** A Lambda function's `code` is a `thermite.asset`: a folder is zipped by the driver, a `.zip` sent as it
  is. An object's `source` is a file's bytes.
- **Tags** are a map, put and taken off by the service's own tagging operations. A service that tags in the
  background (DynamoDB) has its change wait until a read shows the tags.
- **A create after a crash** finds what the one before made (the engine says it is recovering). A resource whose ID
  is its name is looked for by it first. One whose create takes a client token (the model's `idempotencyToken`,
  Route 53's `CallerReference`) sends the engine's nonce in it (D45), the same for the run after a crash and new for
  the next create, and is sent again: AWS answers what the first one made; so does a member the model doesn't mark but
  calls `ClientToken` (OpenSearch's VPC endpoints). Else one whose ID AWS chooses is found by the
  data's `recover`, the first of:
  1. an operation that looks it up by name (SQS's `GetQueueUrl`), or an ID made of the name (an IAM policy's ARN);
  2. a list of them, matched by name (Cognito's `ListUserPools`, Step Functions' `ListStateMachines`), by the name the
     program gives one that takes no tags (Identity Store's users), by a key its parent keeps apart (API Gateway V2's
     route responses), or by the client token its create sent (Route 53's reusable delegation sets, whose create sent
     again answers an error);
  3. the tag `thermite:name`, the name thermite chose, which every create that takes tags puts in its own call: EC2's
     filters find it, and the Resource Groups Tagging API (`GetResources`) anything else's.

  AWS shows what it just made late, the tagging API most, so a lookup that finds nothing is made again for half a
  minute, two in EC2 and three in the tagging API. A lookup lists what a run before made by the same name too (a deleted NAT
  gateway stays listed for an hour, a deleted user pool in the tagging API): the first one still there that the
  create's waiter wouldn't call failed is the one. The tag is the plugin's, never a prop's. An idempotency token the
  mapping doesn't fill is a fresh UUID each call, as the SDKs send. The types that can't yet are listed in
  `tests/test.json` (`unrecoverable`), each with why, and a delete of what such a create left is skipped, as nothing
  can say what it made.
- **Retries** are data: a section's `retry` names the errors AWS answers while it catches up, sent again for as long
  as it says: a role IAM made a moment ago that Lambda can't assume yet, a queue's name SQS keeps for a minute after
  its delete, a table DynamoDB is still tagging.
- **What a change outside the stack touches is read back** where AWS shows it: an object's content (only where the
  program declares `content`), an SSM parameter's value (but a secure string's, which comes back encrypted), the time
  to live and point-in-time recovery of a table.

The physical ID, for `adopt`, is what the delete needs, joined by `|`: a role's name, a queue's URL, a VPC's ID,
`<function>|<statement ID>` for a permission, `<bucket>|<key>` for an object.

### Reads

`aws.getCallerIdentity()`, `aws.getRegion()`, `aws.getAvailabilityZones()`, `aws.ec2.getVpc(...)` and `findVpc`,
`aws.ec2.getSubnets(...)`, `aws.ec2.getAmi(...)` and `findAmi`, `aws.ssm.getParameter({ name })` and `findParameter`
(its value a handle), `aws.secretsmanager.getSecretVersion({ secretId })` and `findSecretVersion` (its value a
handle). Each is an operation of a model with a mapping, as a resource's are (`scripts/factory/providers/aws/reads.mjs`).

## Tests

Run `thermite plugin test plugins/aws` against the local fake.
