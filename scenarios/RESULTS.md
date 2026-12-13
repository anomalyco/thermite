# Scenario results

The 58 stress-test scenarios of the v2 design ([docs/design/scenarios](../docs/design/scenarios/00-findings.md)), rewritten as real programs under the v3 semantics ([design.md](../docs/design/v3/design.md), [api.md](../docs/design/v3/api.md)) and run against the engine in `crates/thermite-engine` with the fake plugin in `scenarios/plugins/fake`. What the engine is and where it stops is in [executable-model.md](../docs/design/v3/executable-model.md).

```sh
./scripts/scenarios.sh               # build, run everything, rewrite the tables below
./scripts/scenarios.sh 07-stateful   # run the scenarios whose path contains the text
```

## How to read a scenario

A scenario is a folder: `thermite.js` (the program), folders with the later edits of it, and `scenario.json`, which lists the steps and what each must show. A step runs one thermite command (`plan`, `apply`, `destroy`, `refresh`, `status`) or a macro: `deploy` applies until the run converges and then applies once more, which must change nothing; `teardown` destroys and checks that nothing is left. Before a command a step can copy an edit over the program (`use`), change the fake cloud from outside (a console edit, a rotated secret, new data for a read) or install chaos: latency, typed failures, and crash points that end the thermite process with `kill -9`.

The runner drives the real binary as a subprocess, makes each stage a step names with `thermite stage new` before the first step that names it (D41), compares the JSON it prints with the step's expectations, and searches every output and every file under `.thermite` for the secret values the scenario planted. What each command printed is in `target/scenarios/<id>/trace.jsonl`.

Each scenario has one of four marks:

- **passes**: the v3 design expresses it, and the engine runs it as the steps say.
- **out of v1**: what the scenario asks for is kept out of v1 by a decision, as Terraform and Pulumi leave it out too. The steps assert what v1 does instead, and the notes name the decision (D37).
- **design gap**: the design can't express what the scenario needs, or expresses it and gets it wrong. The steps assert the behaviour that is the problem, so the gap is something the run shows.
- **engine gap**: the design covers it and the engine doesn't.

Most scenarios that pass still carry a finding. The issue numbers after a note point at the ranked list below.

## Results

<!-- table:start -->
58 scenarios: **52 pass**, **6 out of v1**, **0 design gaps**, **0 engine gaps**.

| # | Scenario | Result | Applies | Notes |
|---|---|---|---|---|
| 01-1 | ORM migration, then deploy | passes | 5 | The migration is a command resource with the migrations directory's hash as its trigger; the handler waits for it with dependsOn. A failed migration is a typed error that blocks the handler and nothing else. An effect a crash interrupted runs again on the next apply (D28): nobody knows whether it ran, so a migration has to be safe to run twice. The v2 marker-table read with refresh at apply is gone: reads are pinned at plan (D2). (I7) |
| 01-2 | Expand/contract across two applies, with a backfill | passes | 2 | Expand, backfill and the dual-write handler are one deploy; the drop is another deploy whose plan is a single create. The backfill's NotReady polling is the retry option. There are no hazard classes and no approval gate in code (D7): the review surface for the destructive step is that one-entry plan. (I6) |
| 01-3 | Half-applied MySQL migration, crash mid-DDL, long backfill | passes | 6 | A failed migration is a typed error with the command's message, and applying again runs it once more only because the agent asked: there are no engine retries for effects. The backfill is one command per batch, keyed by a batch list read at plan, so a crash costs one batch: the interrupted one runs again on the next apply (D28) and the finished ones don't. (I7) |
| 01-4 | Private VPC database, credentials, runner placement | passes | 3 | The run-to-completion task is an effect resource of the plugin with typed outputs (exitCode, logsUrl); the image flows from the build as a pending value, so the task is ordered after the build with no dependsOn. The connection string is a handle from a secret read: the runner greps every plan, log and state file for the planted value. A handle in a prop that doesn't accept secrets is E_SECRET_LEAK at plan. |
| 01-5 | PlanetScale deploy requests: gated cutover, revert | passes | 4 | No approval in code (D7): deploy N opens the request and waits until it is ready, deploy N+1 adds the Cutover, and removing it is the revert, which the plugin refuses with a typed error once the window closed. The request's state is read back by the driver's waiter, not by the program. (I6) |
| 01-6 | Many services, one database, separate stacks | *out of v1* | 4 | Out of v1 by decision (D18, D25, D27): coordinating stacks is CI's job, as it is with Terraform and Pulumi, and a plan marks no change as irreversible. The steps show what v1 does. Cross-stack outputs work: the service stacks read the database from core with per-output pins, a secret output crosses as a handle, planning a consumer before its producer is E_STACK_GONE, and destroying core while it has consumers is E_HAS_CONSUMERS. A lock is per stack, so two stacks apply migrations to the same database at the same time and nothing in thermite serializes them, and rolling the app back after its migration dropped a column plans a plain update, as in Terraform and Pulumi. (I3) |
| 02-1 | Lambda weighted canary with alarm auto-rollback | passes | 4 | The canary is alias props the platform executes (D9). The rollback target is a read pinned at plan. A platform rollback during the bake comes back as the typed error fake.lambda.CanaryRolledBack, the row is not committed and the next plan proposes the same update. Promotion is another deploy whose plan is one update. v2's in-program gate and its fork are gone. (I2) |
| 02-2 | ECS rolling update with circuit breaker and alarm rollback | passes | 4 | The guardrails are data in the plan. When the platform rolls back, the waiter returns fake.ecs.DeploymentRolledBack, the run is red and the row keeps the old revision, so the next plan shows the same update instead of a false no-op. A kill -9 during the wait is recovered by running apply again: the update is issued again and folds into the same deployment. |
| 02-3 | ECS blue/green through CodeDeploy | passes | 4 | The deployment is a resource the platform runs. A kill -9 right after CreateDeployment is recovered by observe-then-ensure: the run finds the deployment it started and does not start a second one. The manual promotion is an edit and another deploy (D9). A rollback by alarm is a typed error. |
| 02-4 | Cloudflare Workers gradual deployments | passes | 4 | 5%, 25% and 100% are three deploys of one edited list, each a plan with a single update; the rollback is a fourth that points everything at the previous version, which a read gave at plan. v2 needed a fork level per step and hit its path budget. The bake between steps is a human's or the platform's, not the engine's (D9). (I2) |
| 02-5 | Promotion gate, 4-hour bake, mid-bake release, abort, crash | *out of v1* | 3 | Out of v1 by decision (D24): thermite never waits for a rollout to finish, keeps no record of one in progress, and serializing deploys is CI's job. The steps show what that means. With a waiter that returns while the platform bakes, a commit that lands mid-bake plans as a routine update over the canary. With one that waits, the apply holds the stack's lock for the whole bake, a second apply is E_APPLY_IN_PROGRESS, and abort stops dispatching without ending the wait. A check for a rollout in progress can come later without changing the API. (I2) |
| 03-1 | Build, ECR, Fargate with digest pinning and a smoke test | passes | 4 | The build is a resource that runs in apply; the digest flows through a template into the task definition as a pending value. The smoke test is an http resource with the retry option and the task revision as its trigger. An unstable rollout fails the service with a typed error and the smoke test is blocked. There is no plan --build in v3: a plan never runs a build (D6), so a first plan can't show the digest. (I14) |
| 03-2 | EKS cluster, nodegroup and in-cluster resources in one program | passes | 1 | The Kubernetes instance takes its target and its token from the cluster, so it is pending in the first plan. That is not a cut (the proposed reading of O7): its resources are planned as creates with dependencies on the cluster and are applied in a later round of the same apply. The branch on the server version is a boolean cut; the outcome matches the approved preview and the apply continues. Destroy works with the program deleted, from the config recorded in the rows. (I17) |
| 03-3 | Helm charts, CRDs and operators | *out of v1* | 2 | Out of v1 by decision (D18): there are no Helm or Kubernetes rules, so a chart is one opaque resource, as a Helm release is in Terraform's and Pulumi's providers. Upgrading 1.16 to 1.17 plans as a one-line update: the plan can't show the webhooks and RBAC the chart renders, nor that Helm leaves the CRDs at 1.16. What works: ingress.hostnames[0].hostname is a literal index into a pending list whose shape the type declares, so the DNS record is planned in the first plan with no cut (v2 cut here on every ingress). (I10, I21) |
| 03-4 | Managed nodegroup replacement with a drain | passes | 4 | Create-first replace (D18) is what v2 lacked: the new group gets a new physical name, exists beside the old one, and the old one is deleted last. A kill -9 between the two is recovered. The drain belongs to the plugin's delete behaviour for the type. The step with protect shows O22: under the rule of D27, protect refuses the routine AMI replace as well, so a resource is either unprotected or can't follow its AMI. (I9) |
| 03-5 | GitOps handoff, approval gates and operator-aware destroy | passes | 3 | The handoff is two deploys: set retain on what Argo will own, then remove the declarations. The plan of the second shows deletes that leave the resources alone, and nothing is deleted. Destroy waits out the Application's finalizer inside the plugin's delete waiter. What v3 doesn't have: approval gates (D7), a stewardship marker for one-step handoff, and any view of what Argo writes afterwards (drift is open, O25). (I1, I6) |
| 04-1 | Atomic static deploy with cache invalidation and rollback | passes | 5 | The build, the upload and the purge are resources ordered by their edges. A failed build blocks the upload and the purge. A kill -9 after the upload and before the purge leaves the purge to the next apply, which runs it once. A plan never runs a build (D6), so the first plan can't show the file diff, and with no build cache (O33) a rollback rebuilds. (I14) |
| 04-2 | Next.js SSR and ISR in the OpenNext shape | passes | 3 | Assets, function, alias, CDN and purge are ordered by data edges and two dependsOn. A new build updates the function in place and leaves the table and the queue alone. A kill -9 between the alias and the purge is recovered and the purge runs once. Two instances of one account differ only by a second thermite.plugin call (D22). (I14) |
| 04-3 | Preview deployments at scale | passes | 3 | thermite.outputs is the primitive v2 lacked: each preview stage reads core@prod and pins only the outputs it uses, creates its resources inside infrastructure core owns, and is destroyed on its own. Core can't be destroyed while a preview reads it (E_HAS_CONSUMERS). A second push to the same PR waits behind the stack lock (E_APPLY_IN_PROGRESS). A slow Neon branch is the retry option. Abandoned previews need a sweep, and stage TTLs are out of v1 (D18). |
| 04-4 | Cloudflare Workers and Durable Objects migrations | passes | 3 | Dropping a class that holds data is refused at plan, with a fix an agent can follow: the plugin's plan() returns a refusal, and the plan reports it as E_PLUGIN_REFUSED with the plugin's message and fix (D29). Nothing is silently converted. Retiring the class instead is an ordinary reviewed update, and the two-deploy choreography is two plans. (I8) |
| 04-5 | Frontend/backend link, canary promotion, rollback | passes | 6 | Promotion and rollback are edits of constants: each is a plan with a single update on the alias. A new release runs the migration before the alias moves; a kill -9 between the two is recovered without running the migration again. Published versions are kept by retain, so a rollback pins one of them. The in-program approval is gone (D7). (I6) |
| 04-6 | Volatile plan-time reads against the determinism guarantee | passes | 2 | Pins are part of what a plan is computed from, so a saved plan is one fixed thing: applying it later uses the read results it carries and does not ask GitHub again, and a new plan asks again and may differ. Two plans in a row over an unchanged world are the same plan, by ID. v3 has no refresh-at-apply reads; a read has no retry option either, so a health check that needs polling is an http resource. (I13) |
| 05-1 | Ephemeral PR preview environments | passes | 3 | The first deploy pins the account, stops at a boolean cut on table.streamArn and continues in the same apply because the outcome equals an approved preview. A kill -9 after a create is recovered by running apply again. Destroy works with the program deleted. Stage TTLs and sweeps are out of v1 (D18). (I18) |
| 05-2 | Promoting one artifact through dev, staging and prod | passes | 6 | thermite.outputs can read another stage of the same stack, which gives promotion with no new concept: only dev builds, staging and prod deploy the artifact the earlier stage recorded, and the plan pins it. A prod plan made before staging moved is E_PLAN_STALE. What is left of the v2 gap: with no build cache (O33) a rollback is a rebuild in dev, and nothing checks the artifact's bytes beyond the hash the build reports. (I14) |
| 05-3 | Cross-stack references between independently deployed stacks | passes | 6 | thermite.outputs gives what v2 lacked: stack outputs recorded in state, per-output pins, E_PLAN_STALE for a consumer plan made before the producer moved, E_HAS_CONSUMERS when the producer drops an output in use or is destroyed, E_STACK_GONE for a producer that isn't deployed, and E_OUTPUT_MISSING at the consumer's own plan for an output the producer doesn't return (D25). What stays the consumer's to find out: when core replaces its VPC the outputs change value, and core's plan says nothing about the consumer that is about to be stranded. The consumer sees it at its next plan: coordinating stacks is CI's job (D25). (I3) |
| 05-4 | Multi-account organization, fan-out | passes | 2 | v2 wrote every bucket into the deployer's own account with a green plan. In v3 each member account is its own thermite.plugin instance whose target is the account the org stack just created, every change carries its ctx, and the credentials are verified against the target (E_WRONG_ACCOUNT). One program, one plan, one apply: the pending instances land in a later round. Thirty accounts are still thirty instances written out by a loop. (I17) |
| 05-5 | Bootstrapping the state backend itself | *out of v1* | 1 | D49 supports S3 with KMS for new projects. Migrating existing state remains out of v1. The bootstrap stack itself is four resources and applies on local state. Its destroy goes through because its program protects nothing: the guard v1 has is protect on the bucket, as Terraform's prevent_destroy and Pulumi's protect are. (I22) |
| 05-6 | Monorepo with many stacks; multi-region within one stack | passes | 3 | Region is an instance, so one stack spans three of them and each change shows its ctx. Stacks share a constructor by importing a file above their directories; the import and export syntax is rewritten because psychoscript has no export yet (O37). An edit of the shared file shows up in the plans of the stacks that import it and not in the others. Ordering a fleet of stacks along their references is the caller's job: there is no multi-stack command. (I23) |
| 06-1 | ACM certificate validated through Cloudflare, then CloudFront | passes | 4 | The first plan stops at a plain cut on the list of validation records and shows two creates. The first apply creates them and ends incomplete, naming the next plan; the second apply converges. Later plans are complete. When the certificate is replaced the cut opens again, and the plan lists every existing row behind it as undetermined and touches none of them (property 7). The cost is real: a list whose length is known after apply is one extra approval round on a first deploy. (I10) |
| 06-2 | Wildcard DNS-01 certificate, propagation waits, renewal | passes | 1 | cert.validationOptions["*.anoma.ly"] is a literal key into a pending map: a data position, so the first plan is complete with five creates and no cut. The propagation wait is an http resource with retries. A renewal changes the certificate's outputs and no input, and a plan compares inputs, so it stays empty. That is also the limit: v3 has no drift or refresh (O25), so a failed renewal is invisible too. (I1, I10) |
| 06-3 | Cross-account domain delegation | passes | 2 | The seam v2 wired by hand is thermite.outputs: the parent reads the child's name servers from state as plain data and loops over them. Planning the parent first is E_STACK_GONE, and destroying the child while the parent delegates to it is E_HAS_CONSUMERS. Each stack verifies its own credentials against its own account. |
| 06-4 | Database password rotation with zero downtime | passes | 5 | v2's rotation silently no-opped because only the handle was hashed. Here the fingerprint is in every row that takes the secret: after a rotation in the store the plan shows an update, with the rotation as its cause, on exactly the resources that hold it, and the function that only holds the ARN is untouched. A rotation between plan and apply is E_SECRET_ROTATED. thermite rotates nothing itself, so a dual-password window is a property of the store. |
| 06-5 | KMS keys, grants, windowed deletion | passes | 3 | The four dependents fan out once the key exists. The grant token is a secret output: a handle in the program, ciphertext in state and in the stack's outputs. Changing the grant's operations is a create-first replace. Destroy is refused while the key is protected. One hole: the key's delete is a scheduled deletion, and once the plugin has scheduled it the row is gone, so nothing tracks a key that sits in pending deletion for 30 days or can cancel it. (I4, I9) |
| 06-6 | API-provisioned OAuth app, one-shot secrets, a human step | passes | 3 | The app's key and client secret are secret outputs, captured at create and never readable again: handles in the program, sealed in state. v2 suspended the apply for the human installation; v3 has nothing to suspend. The first apply creates the app, the read finds no installation, that equals the approved preview and the run converges with one resource. After someone installs the app, the next plan shows the rest. A kill -9 right after the create doesn't make a second app. (I6) |
| 07-1 | Applied but nothing happened: pending maintenance and drift churn | passes | 2 | The modify call succeeds and the change waits for a maintenance window. The plugin reports the version as deferred, and the row records that (D23): the plan is empty, the stack's own output says the old version is still live, and status and refresh list the field as accepted and not live, apart from drift. When the platform's automatic minor upgrade then moves the database, the next refresh sees the output move: --check exits 2, and written to state it becomes an ordinary change in the plan. Nothing notices until someone runs refresh: a plan doesn't read the cloud. (I1) |
| 07-2 | RDS major version upgrade: one-way writes | passes | 3 | Whether a major version change is an update or a replace depends on allowMajorVersionUpgrade, which flat per-prop data can't say; the plugin's plan() decides, and protect turns the accidental replace into E_PROTECTED at plan. The upgrade's plan shows the parameter group replaced create-first, a snapshot and an update. A failed upgrade is a typed error and leaves the row as it was. One finding: the snapshot must take the cluster's ID and the cluster must wait for the snapshot, which records can't express in a top-to-bottom program, so the ID comes from a read. What is missing by decision (D7): nothing marks this update as irreversible. (I6, I11) |
| 07-3 | Replacements that destroy data: an S3 rename | passes | 5 | The staged rename is plain edits: commit 1 creates the new bucket, copies and flips the CDN with no delete in its plan; commit 2 removes the old bucket, which protect refuses until the flag is taken off in a deploy of its own. Moving the bucket into a component without renamedFrom would delete it and create an empty twin: the plan stops with E_RECREATE_AMBIGUOUS. With renamedFrom the move is a rename that calls no plugin. Open in the design: how a program says that a twin really is a new resource. (I9) |
| 07-4 | Restore from backup as part of a deploy | passes | 4 | Restoring to a new name works: the restore, a verification with retries and the DNS flip are ordered by their edges, the branch on a created boolean is a cut whose outcome matches an approved preview, and a kill -9 during the restore is recovered by the physical name in the intent. Restoring under the same name is two keys, a create and a delete, and deletes run last, so the create fails with a typed NameInUse and nothing is lost. The design has no way to order a delete before a create of another key: the same-name restore has to be two deploys, with the old cluster gone before the restore is verified. (I15) |
| 07-5 | Brownfield import and state surgery | passes | 5 | adopt is an inert import: the plan reads the live resource, the apply writes the row and makes no cloud call. A declaration that differs from the live resource shows the difference as an update in the same plan, so an import that would mutate production says so before it does. One that differs in a prop that replaces the resource plans adopt and replace, as Terraform's import does, and protect refuses it. Moving a resource between stacks is retain, remove, adopt: three deploys and the resource never blinks. Bulk import from tfstate is out of v1 (D18), so an estate is one adopt per resource. |
| 07-6 | Retained and orphaned resources | *out of v1* | 3 | Out of v1 by decision (D26): a retained resource drops out of state, as with Terraform's removed block and Pulumi's retainOnDelete. On destroy both rows are dropped and both resources survive, and the destroy's output lists them under left with the physical IDs they are adopted by again; after that status knows nothing of them. The other half works: deleting a database whose deletion protection is on is refused at plan with the two-step fix, not at apply. (I4) |
| 08-1 | SQS to Lambda with a dead-letter queue and least privilege | passes | 2 | Six creates in one complete plan; the ARNs flow into a JSON string and a policy document as data. The event source mapping retries the transient errors its type declares; when the retries run out it fails alone, and the next apply finishes it without creating anything twice. A console edit of batchSize would not be seen: there is no drift check (O25). (I1) |
| 08-2 | SNS to SQS fan-out and the grant-ordering race | passes | 1 | dependsOn expresses the ordering no value carries, and the plan shows it as a dependency. Without it the subscription and the grant are ready at the same moment and nothing says that is wrong: the design has no lint or check command (O34), so delivery-critical ordering stays something the author has to know. The cyclic variant of v2, two inline policies that name each other, can't be written: a record doesn't exist above the line that declares it. (I20) |
| 08-3 | Two services that reference each other's URLs | passes | 1 | v2 printed a green plan for the cycle and then hung at apply. In v3 the cycle can't be written: resource calls are synchronous and return records, so a program can only use a record below the line that declares it, and the naive program fails at plan with JavaScript's own error at the line that reads the URL too early. No cycle detection is needed. Breaking the cycle is a catalog matter: a type that sets one side's environment after both exist. The error an agent gets for the naive program is JavaScript's, with no thermite fix attached. (I19) |
| 08-4 | Third-party webhook: Stripe registration and signing secret | passes | 3 | The endpoint is a resource with a secret output, so the signing secret has a sanctioned path: a handle in the program, bytes only in the plugin call that sets the handler's environment, ciphertext in state and in the stack's outputs. A kill -9 after the registration doesn't register twice. A domain change is a create-first replace: the new endpoint exists and the handler has its secret before the old one is deleted. v2's handler-needs-secret, registration-needs-handler cycle is broken the same way as 08-3. (I19) |
| 08-5 | Step Functions: folded JSON and IAM propagation | passes | 1 | JSON.stringify over pending ARNs yields a string that keeps its parts, so the definition is in the first plan. The state machine's create retries the propagation error its type declares transient. In prod the branch on the table's stream is a boolean cut whose outcome equals an approved preview; in dev the plugin's plan() already knows the stream is null and the plan is complete, with nothing to preview. |
| 08-6 | Cross-account event backbone: two stacks that need each other | passes | 4 | v2's stale pin passed as a no-op. In v3 a pin lives from a plan to its apply, and every new plan reads the producer's outputs again: after the hub replaces its rule, the member's next plan shows the permission moving to the new ARN. Two stacks that read each other are E_STACK_CYCLE, so one side uses a name by convention. The hub can't be destroyed under its consumer. What is open: between the hub's apply and the member's next deploy the member is broken, and the hub's plan says nothing about it (cascades are out of v1). (I3) |
| 09-1 | Stripe: immutable prices, write-only secrets, archive-not-delete | passes | 4 | All three v2 breaks have an answer. A price bump is a replace, and replace is create-first (D18): the new price exists before the old one is archived, and a kill -9 in between leaves the lookup key held by a live price. The webhook secret is a secret output with a sanctioned sink. A delete means what the type's data says: archive for prices and products, a real delete for the endpoint. Changing the endpoint's events updates it in place and doesn't touch the secret or the resource that stores it, because the type marks the output stable. |
| 09-2 | GitHub: unreadable secrets, creates without idempotency, rename | passes | 5 | A repository create has no idempotency key, and a kill -9 after it is still recovered: the physical name is in the write-ahead intent, so the next run looks before it creates. A secret rotated in the store shows as one update on the resource that takes it, by fingerprint, and GitHub is never asked for the value. A rename is an in-place update because the type's data says the name doesn't force a replace. Destroy stops at the protected repository. |
| 09-3 | Vercel and Cloudflare: cross-SaaS domain verification | passes | 2 | Four instances, one plan, no cut: domain.verification[0] is a literal index into a pending list with a declared shape, where v2 cut on the same line. The wait for Vercel to verify the domain is the retry option on the redirect; when verification takes longer than the retries the redirect fails with a transient typed error and a later apply finishes it. There is no engine-level waiter for a state that flips outside: it is retries, or another apply. (I10, I13) |
| 09-4 | WorkOS, Auth0: SSO setup as a wait on a third party, secret rotation | passes | 3 | The customer's side of the SSO setup happens outside any deploy, so the program asks with a read instead of trusting a recorded output. First deploy: the branch is a cut, the connection turns out unlinked, that equals the approved preview and the run converges without the directory user. After the customer finishes, one more deploy creates it; v2 needed two. Rotating the Auth0 client secret is a prop bump, and because the type doesn't call that output stable, the resource that stores it is planned as an update in the same plan. api.scopes is known at plan because it echoes a prop, and its values carry a label that says they came from the API: the grant waits for the API without a dependsOn. (I1, I11) |
| 09-5 | Neon, PlanetScale, LaunchDarkly: branches, a human in the deploy request, flags | passes | 4 | The open pull requests are a read, so the per-PR branches are a plain loop with IDs from data, and a closed PR is a delete in the next plan. Adopting the default branch works with an ID that is itself known after apply: the adoption runs once the project exists and makes no cloud call. Flags show the cost of having no drift check (O25): a flag ops turned on in the UI is left alone as long as the program doesn't touch it, and silently reset the moment an unrelated prop of the same resource is edited, because the plan compares the program with state and never with the live flag. (I1) |
| 09-6 | Slack app and a post-deploy notification | passes | 3 | The worker's URL is pending and sits deep inside the app's manifest: it flows through, and only those leaves are known after apply. The signing secret is a secret output that goes back to the worker through a secret-binding resource, which is how the cycle is broken. The notification is an effect whose dependsOn names what it follows; there is no after-apply trigger. When a kill -9 hits just before it fires, the next apply sends it (D28). An interrupted effect always runs again, so a crash that came just after the send would post the message twice. A scope change is a plain update, and the reinstall it needs from a human is nothing the plan can show. (I6, I7) |
| 10-1 | Drift detection and reconciliation | passes | 4 | Drift is found by a manual refresh (D23). A plan compares the program with state and never reads the cloud, so console edits leave it empty. thermite refresh reads every resource and reports what differs, with the fields; --check turns that into an exit code for a scheduled run; --write records it in state and touches nothing else. The next plan then shows the drift as ordinary changes: an update that puts a declared value back, and a create for the route table someone deleted. An update that meets a resource that is gone stops with E_RESOURCE_GONE and the fix to refresh: apply doesn't create it again on its own, because the plan showed an update. (I1) |
| 10-2 | Kill -9 mid-apply, resume elsewhere, partial failures | passes | 3 | The plan is approved, the run is killed with SIGKILL after the load balancer exists in the cloud and before its row is written, and the same command with the same plan ID continues after the dead run's lock expired: the load balancer is found by the physical name in its write-ahead intent, nothing is created twice, and nobody approves anything again. Between the two runs a refresh checks nothing and says so with exit code 3: after an interrupted deploy state doesn't say what exists (D23). The engine lets a plan be resumed after the serial moved when the run that moved it was applying that plan (O21). A catch around a resource call is dead code (D5): the fallback is an edit after reading the typed error. Not covered: rows written by an older plugin version (O9). (I16) |
| 10-3 | Long creates and throttling at scale | passes | 2 | 299 resources in one plan, applied in parallel by their dependencies while every seventh create is throttled and the database fails twice for capacity before it succeeds. A kill -9 mid-way is recovered with no duplicates. Slow creates hold up only what depends on them. The friction: throttling is the API's behaviour, not the resource's, and the only place the design gives retries is a per-resource option, so the program threads the same option through every call. The design says nothing about rate budgets or a plugin-level retry policy. (I12) |
| 10-4 | Concurrent agents on one stack | passes | 4 | Two agents plan against the same serial. While A's apply holds the stack's lock, B's apply is E_APPLY_IN_PROGRESS and a plan still works, reading the last committed state. When A is done the serial has moved and B's plan is E_PLAN_STALE; B plans again and applies. The lock expires, so a dead holder can't block the stack (10-2). v2's mid-apply approval that a crash asked for twice doesn't exist (D7). (I16) |
| 10-5 | Destroy with tricky dependencies | passes | 2 | Destroy works from state, in reverse dependency order, with the plugin's delete waiter riding out a security group that lambda network interfaces still hold. A kill -9 in the middle is recovered by running destroy again: what was deleted is gone from state, what was in flight is asked again, and already gone counts as deleted. A protected database with deletion protection is refused before anything is deleted, with both reasons; turning the two off is an edit and an apply first (there is no unlock step in the plugin contract). A bucket that still has objects fails alone with a typed error, and the destroy finishes once it is empty. (I8, I9) |
| 10-6 | Disaster recovery (lost state) and the audit trail | *out of v1* | 3 | Out of v1 by decision (D18, D26): lost state is recovered by adopt, one resource at a time, with no recover command, and there is no audit trail. Losing the state loses the stage with it, as a Pulumi stack goes with its checkpoint, and thermite stage new makes it again (D41). It loses nothing in the cloud and creates nothing twice: the first plan shows four creates, because a plan never reads the cloud, and the apply fails each create with E_OWNED and the physical ID to adopt. That holds for types whose create recovery finds a resource by its name; a type recovered by an idempotency key alone would be created twice. The adopt plan is where the code and the cloud meet: the console's resize shows as an update that would undo it, and the author picks. A write-only prop can't be compared, so adopting the database and the function sends the secret again, as an import does in Terraform. State keeps no history, and status knows only the last run. (I5) |
<!-- table:end -->

## Model checks

Four checks that aren't scenarios of the v2 set. They pin what the scenarios rely on and don't each exercise: the errors a program's author gets, what a pending value can and can't do on psychoscript's labels, the plugin contract, and secret handles.

<!-- checks:start -->
| # | Scenario | Result | Applies | Notes |
|---|---|---|---|---|
| 00-1 | Authoring mistakes are located errors with a fix | passes | 0 | One correct program and the same program with one mistake at a time. Each mistake stops the plan with one diagnostic that has a code, the file and line of the program, and a fix an agent can apply: a misspelt type or prop (with the nearest names), a missing or mistyped prop, an output the type doesn't have (E_NO_SUCH_ATTR at the line that reads it, whether anything uses it or not, where plain JavaScript would hand back undefined; D30), an ID built from an output, the same key twice, an unknown option, .with() (D22), a clock read, a clock read the source doesn't show, a missing import, a plain JavaScript error, outputs that aren't an object. A syntax error is found by thermite lock, which scans every file. |
| 00-2 | Pending values: what flows and what cuts | passes | 1 | Pending values as a program sees them, on psychoscript's labels. A pending value flows through props, arrays, objects, spreads, templates, + with text, JSON.stringify and literal indexes into declared shapes, and a question with one answer (its type, null, a template with text in it) is answered where it is asked, so it is no cut: one complete plan. A branch or a comparison on one is a boolean cut with a preview of each answer; a loop, a computed key and a method of a pending list are plain cuts where they are made. Arithmetic, a string method or a built-in gives a value computed from a pending one, which is a plain cut at the operation, where the derivation hook sees it. A try/catch can't swallow a cut. A typeof used as data is the declared type, a spread of a pending list is pending, a string method or arithmetic that gives the placeholder back is a cut at the operation, and a branch on text with something around its pending part is no cut however the text was bound (psychoscript 0.7.0: derivations, parts of text, spreads). |
| 00-3 | The plugin contract: components-only plugins, promises, declared errors | passes | 3 | A plugin that only exports components (D21) is loaded without config and its components take instances as arguments; what they declare is keyed under the component's ID and located at the program's line, not the plugin's. Config on such a plugin is E_PLUGIN_NO_CONFIG, and a type of a plugin loaded without config is E_PLUGIN_NEEDS_CONFIG. At apply the engine checks the driver against the plugin's own promises: an output plan() showed as known must come back equal (E_PROVIDER_INCONSISTENT), and an error tag the type didn't declare is a plugin bug (E_PLUGIN_UNDECLARED_ERROR). |
| 00-4 | Secret handles: they flow, and nothing reads them | passes | 1 | A secret read returns a handle. The handle goes into a prop that accepts secrets, into a template and into the stack's outputs, and the plan shows a fingerprint and never the value. Everything that would look at it is an error at the line that tries: a branch, a comparison, a method, a prop that doesn't take secrets, a logical ID. A literal where a secret belongs and a secret that doesn't exist are errors too. The runner checks every output and every file under .thermite for the planted value. |
<!-- checks:end -->

## Design issues, ranked

Ranked by what they cost in the runs: a design gap first, then silent wrong results, then extra deploys and friction. "Evidence" lists the scenarios whose steps show the issue.

Decisions made after the first runs answer the first eleven issues: D23 (I1), D24 (I2), D25 (I3), D26 (I4, I5), D27 (I6, I9), D28 (I7), D29 (I8), D30 (I10) and D31 (I11). They are in [design.md](../docs/design/v3/design.md), Appendix A. The engine and the scenarios follow them now, except where [executable-model.md](../docs/design/v3/executable-model.md), section 6, says otherwise. Each of those issues keeps the text of what the first runs found, and a line under it says what changed since. A scenario in bold was a design gap then.

### I1. Drift is invisible

Evidence: **07-1**, **10-1**, 03-5, 06-2, 08-1, 09-4, 09-5.

A plan compares the program with state and never with the cloud. Drift is open in the design (O25), and the runs show what that means:

- A console edit that opens a security group to the world plans as no changes, and an apply is a no-op. So does a resource deleted by hand (10-1).
- A change the platform accepted and deferred is recorded as done. The row holds the declared version, the stack's own output says the old one is live, and every later plan is empty (07-1).
- A flag that ops turned on in a UI stays on until someone edits an unrelated prop of the same resource. Then the apply turns it off, and the plan showed only the edit (09-5).
- A failed certificate renewal can't be seen (06-2).

These are two problems. One is a read before a write: compare the live resource with the row before changing it, which is the `E_DRIFTED` the review synthesis proposed. The other is 07-1, which a refresh doesn't fix: an input that was accepted is not an input that took effect, and state has one field for both.

**Since (D23):** `thermite refresh` reads every resource and reports what differs, and a driver says which props the platform accepted and hasn't applied, which the row records as deferred. 10-1 and 07-1 pass. A plan still doesn't look: nothing is found until someone runs refresh.

### I2. A long platform rollout has no place in the model

Evidence: **02-5** (gap), 02-1, 02-4.

D9 says the platform runs a rollout and anything else is another deploy. That holds for a canary of minutes. For a bake of hours it leaves two bad choices. If the plugin's waiter returns while the bake runs, state has no record that a rollout is in progress, and a commit that lands mid-bake plans and applies as a routine update over the canary. If the waiter waits, the apply holds the stack's lock for the whole bake, every other apply is `E_APPLY_IN_PROGRESS`, and `abort` only stops dispatching: it can't end a call that is waiting. The design needs a row state for "in progress" that a later plan refuses to deploy over, or a lock narrower than the stack.

**Since (D24):** thermite never waits for a rollout to finish. Rollout settings are props, ramping is another deploy and serializing deploys is CI's job. The fake plugin's rollout types still wait (02-1 to 02-3). 02-5 is marked out of v1 (D37).

### I3. Stacks that share something have nothing between them

Evidence: **01-6** (gap), 05-3, 08-6.

`thermite.outputs` works: per-output pins, `E_PLAN_STALE`, `E_HAS_CONSUMERS`, `E_STACK_GONE` and `E_STACK_CYCLE` all fired where they should. Two things are missing. A lock is per stack, so two stacks run migrations against one database at the same time (01-6). And when a producer changes the value of an output a consumer uses, the producer's plan says nothing: the consumer is broken from the producer's apply until its own next deploy (05-3, 08-6). Shared locks and cascades are out of v1 (D18). The second has a cheap half: the producer already knows its consumers, because it refuses to drop an output they use, so its plan could name the consumers a changed value strands.

**Since (D25):** nothing new in v1. Coordinating stacks is CI's job, and a consumer that reads an output its producer no longer returns gets `E_OUTPUT_MISSING` at its own plan (05-3). 01-6 is marked out of v1 (D37).

### I4. Retain and scheduled deletion make thermite forget

Evidence: **07-6** (gap), 06-5.

`retain` drops the row and leaves the resource (D16). After a destroy nothing knows the retained database and bucket exist: `status` shows no resources, and cleaning up later means adopting each by a physical ID that only the deleted state knew. A KMS key has the same hole from the other side: its delete is a scheduled deletion, the row is gone once it is scheduled, and nothing tracks the thirty days or can cancel them. State needs a record of what was left behind that survives the rows.

**Since (D26):** a retained resource drops out of state, as with Terraform and Pulumi. Since D37 the plan's delete and the destroy's `left` name the physical ID it is adopted by again, as Terraform's plan shows a resource it stops managing, and 07-6 is marked out of v1.

### I5. Lost state is recovered by hand, and there is no history

Evidence: **10-6** (gap).

Losing the state creates nothing twice: every create finds a resource it doesn't own and fails with `E_OWNED` and the ID to adopt. That depends on the type's create recovery finding a resource by name; a type recovered by an idempotency key is created a second time once the provider has forgotten the key. Recovery is then one hand-written `adopt` per resource. Adopting a resource that has a write-only prop is never pure: the engine can't compare a secret it can't read, so the plan shows an update and the apply sends the secret again. The scenario's audit half has no answer: D18 puts the audit trail out of v1, state keeps no history, and `status` knows the last run only.

**Since (D26):** lost state is recovered by adopt, with no bulk import in v1. Every write of local state keeps the version before it as a `.bak`. 10-6 is marked out of v1 (D37).

### I6. No human step, and nothing marks an irreversible change

Evidence: 01-2, 01-5, 03-5, 04-5, 06-6, 07-2, 09-6.

D7 took approvals out of programs, and every scenario that had a gate became two or three deploys. That worked every time, and the plans got small: the plan of the gated step is often one change. The cost is in what that plan says. Dropping a column is "create a Command" (01-2). A one-way major version upgrade is "update" (07-2). Policy on stacks and stages is meant to decide what needs approval, and it has nothing to key on: no change carries a mark that it destroys data or can't be undone. A plugin's `plan()` already decides update or replace; it could say `irreversible` as well.

**Since (D27):** do what Terraform and Pulumi do. A plan tells create, update, replace and delete apart, and nothing marks a change as irreversible.

### I7. An effect that a crash interrupted needs a decision nobody designed

Evidence: 01-1, 01-3, 09-6.

When the process dies while a command or an HTTP call is in flight, nobody knows whether it ran. The prototype doesn't run it again on its own: the next apply ends incomplete with `E_EFFECT_INTERRUPTED`, and `thermite resolve <key> --as done|retry` records the answer. That command is the prototype's invention; O33 leaves interrupted effects open. An effect that is safe to repeat could say so in its props and skip the question.

**Since (D28):** an interrupted effect runs again on the next apply, and an effect has to be safe to run twice. `thermite resolve` and `E_EFFECT_INTERRUPTED` are gone (01-1, 01-3, 09-6).

### I8. A plugin can't refuse an update at plan

Evidence: **04-4**, 10-5.

The plugin contract lets a type's data refuse a delete, and lets `plan()` choose an action and report known outputs. Nothing lets a plugin stop a plan with a fix, and dropping a Durable Object class that holds data has to be stopped there (04-4). The prototype adds it: `plan()` may return `{ refuse: { code, message, fix } }`. The same contract has no step that unlocks a delete: a database with deletion protection needs an edit and an apply before a destroy (10-5).

**Since (D29):** a refusal from `plan()` is the diagnostic `E_PLUGIN_REFUSED`, with the plugin's message and its fix when it gave one. 04-4 passes.

### I9. What protect does

Evidence: 03-4, 06-5, 07-3, 10-5.

Open as O22. The prototype follows Pulumi: a protected resource can't be deleted or replaced, and the plan fails. It caught every accident in the runs (07-2, 07-3). It also refuses the routine replace: a protected nodegroup can't follow its AMI (03-4), and every intended delete is two deploys, one to unprotect and one to delete (07-3, 10-5).

**Since (D27):** that is the decision: protect blocks delete and replace.

### I10. A list whose length is known after apply costs an approval round

Evidence: 06-1; the cure in 03-3, 06-2, 09-3.

A loop over such a list is a plain cut. Nothing can be previewed, the first apply ends incomplete, and a second plan has to be approved (06-1). When the producer is replaced later the cut opens again. What kept this rare is declared output shapes: a literal index or a literal key into a pending list or map is data, so `domain.verification[0]` and `cert.validationOptions["*.anoma.ly"]` planned with no cut where v2 stopped (03-3, 06-2, 09-3). The same idea would close 06-1: let a type declare a list's length as a function of its props (part of O24).

**Since (D30):** full prop and output schemas are required, and a type declares no plan-time shape in v1. A list of unknown length costs the extra round on a first deploy.

### I11. A value that is known at plan carries no dependency

Evidence: 07-2, 09-4.

An output that echoes a prop, or that is stable and already in state, is a plain value in the program, and nothing says where it came from. So it orders nothing: `api.scopes` needs a `dependsOn` beside it (09-4). Labels in the VM would fix that half. The other half is the design's: a snapshot that must be taken of a cluster before the cluster is upgraded needs the cluster's ID and must come first, and a record doesn't exist above the line that declares it, so the ID comes from a read (07-2). If known values did carry edges, that program would be a cycle. The design treats "this value came from that row" and "this must happen before that" as one graph, and the two differ.

**Since (D31):** labels in the VM are a prerequisite: a known value keeps where it came from. The engine runs on psychoscript's labels now (since psychoscript 0.6.0), and a known output's label orders what uses it: 09-4 has no `dependsOn` beside `api.scopes` any more. The other half stands: a known value carries an edge, so 07-2 still takes the cluster's ID from a read.

### I12. Retries are per resource and throttling is per API

Evidence: 10-3.

The only place the design gives retries is a resource option (D5). An API that throttles fails any call, so a program of 299 resources passes the same `{ retry }` to every one of them. The types' error sets already say which errors are transient; a retry policy on the plugin instance, and a rate budget, are missing.

### I13. A read can't wait

Evidence: 04-6, 09-3.

Reads are pinned at plan and have no retry. Waiting for something that changes outside a deploy, such as a domain a provider verifies, is an http resource with retries or another apply. There is no waiter in the engine for a state a read observes.

### I14. Builds are outside the plan

Evidence: 03-1, 04-1, 04-2, 05-2.

A plan never runs a build (D6), so a first plan can't show an image digest or a file diff. With no build cache (O33) a rollback is a rebuild, and promoting one artifact through stages relies on the hash the build reported.

### I15. A delete can't be ordered before a create of another key

Evidence: 07-4.

Restoring a database under its own name is a create of one key and a delete of another. Deletes run last, so the create fails with a typed `NameInUse`. Nothing is lost, and the restore has to be two deploys with the database gone in between. Destroy-first exists only within one key, as a type's replace order.

### I16. Resuming a plan after the serial moved

Evidence: 10-2, 10-4.

Open as O21. A run that dies half way has moved the serial. If that makes its plan stale, a crash forces a second approval of a plan that is already half applied. The prototype lets `apply --plan` continue when the run that moved the serial was applying that same plan, and gives `E_PLAN_STALE` otherwise.

### I17. Pending plugin instances

Evidence: 03-2, 05-4.

Open as O7. The prototype reads "the next stage" as a later round of the same apply, not as a cut: the resources of an instance whose config is pending are planned as creates and applied once the config exists. Both scenarios ran in one apply. The price is that such an instance's credentials are checked against its target only when it resolves, during the apply.

### I18. The account pin starts after the first deploy

Evidence: 05-1.

By the account-pin decision a stage with no declared account pins the one its credentials reach, on its first deploy. After that the pin holds (`E_WRONG_ACCOUNT`). For preview stages every deploy is a first deploy, so a preview made with the wrong credentials lands in the wrong account, and the only signal is the pinning line of a plan that nobody reads for a preview.

### I19. A cycle can't be written, and the error for trying is JavaScript's

Evidence: 08-3, 08-4.

v2 printed a green plan for two services that need each other's URL and hung at apply. In v3 the program can't be written: a record doesn't exist above its line. That is the right outcome, with two rough edges. The naive program fails with a `ReferenceError` that has a line and no thermite fix. And breaking the cycle is a catalog matter: it takes a type that sets one side after both exist, and where a provider has none the cycle stays.

### I20. Nothing checks an ordering that no value carries

Evidence: 08-2.

A subscription that must come after a queue policy needs a `dependsOn`. Without it the plan is just as green and the first deliveries are dropped. There is no lint and no check command (O34).

### I21. A Helm chart is one opaque resource

Evidence: **03-3** (gap).

By decision (D18). An upgrade of a chart plans as a one-line update: the plan can't show the webhooks and RBAC the chart renders, or that Helm leaves the CRDs at the old version. A Helm release is one resource in Terraform's and Pulumi's providers too. 03-3 is marked out of v1 (D37).

### I22. The state backend can't be bootstrapped or guarded

Evidence: **05-5** (gap).

D49 supports a shared backend for new projects but no `backend migrate`. The guard against a destroy of the stack that holds other stacks' state is `protect` on its bucket, as Terraform's `prevent_destroy` is; the scenario's program sets none. 05-5 is marked out of v1 (D37).

### I23. Many stacks are the caller's job

Evidence: 05-6.

Ordering a fleet of stacks along their `thermite.outputs` references is done by whoever runs the commands. There is no multi-stack command.

## Open items: what the engine did, and what is decided

Running programs needed an answer to these before any decision gave one. D32–D43 (Dec 11) decided most of them, the
engine's answer where Terraform or Pulumi do the same or the decisions leave no other, and changed two: a local
plugin source and `thermite.outputs`' stage. The ones still open say so.

| Open item | What is decided, or what the engine does |
|---|---|
| O1: the project root | Decided (D38): the nearest directory with a `thermite.lock`, and every stack under it |
| O5: relative paths | Decided (D32): a plugin source and an import are read from the file that names them, an asset and another stack's path from the stack's directory. Before D32 a plugin source was read from the root |
| O3: the stage | Decided (D38, D41): `--stage` is required, and it names a stage of the stack: `thermite stage new` makes one, `thermite init` makes `dev`, and any other is `E_STAGE_UNKNOWN`. Before D41 a name wasn't checked |
| O4: `thermite init` | Decided (D38): a program that runs on the shipped plugins, locked, with `.thermite/` kept out of version control |
| O6: the shipped plugins | Decided (D38): `thermite:command`, `thermite:http`, `thermite:build`, `thermite:random` and `thermite:file`, with no version of their own: the pin records the binary's |
| O7: pending instances | Decided (D38): not a cut. Planned, and applied in a later round (I17) |
| O11: codes the decisions don't name | Decided (D38): `E_BACKEND` and `E_THERMITE_VERSION` for a lockfile this binary can't work with, `E_PLUGIN_SOURCE` for a source the lock can't read, `E_PLUGIN_NO_CONFIG` and `E_PLUGIN_NEEDS_CONFIG`, `E_NOT_FOUND` for a `get*` read that finds nothing |
| O17: key custody | Open. A random key per project in `.thermite/key`, readable by its owner. Sealed values are ChaCha20-Poly1305 under it, and a fingerprint is a keyed digest |
| O18: the lockfile | Decided (D38): JSON, `id`, `name`, `thermite`, `backend` and a pin per source key (`name`, `version` when the plugin has one, `hash`, `commit`). `thermite lock` writes the running binary's version as the one the project requires |
| O19: plans and exit codes | Decided (D38): `apply` plans and applies. `apply --plan <id>` applies a saved plan; every plan is saved by ID in the store. An apply and a destroy ask only a person at a terminal, and `--yes` skips it (D42). Exit codes: 0 converged, 1 failed, 2 usage, 3 incomplete |
| O20: cuts at apply | Decided (D38): an outcome that equals an approved preview counts as approval. Anything else ends the run as incomplete, with the ID of the plan to approve next, once everything the approved plan showed has run |
| O21: staleness | Decided (D38): a plan may be resumed by the run that was applying it (I16). `E_DIVERGED` isn't kept |
| O22: protect | Decided (D27): refuses delete and replace at plan (I9) |
| O23: option forms | Decided (D35): `dependsOn` records, `protect` and `retain` booleans, `renamedFrom` a key, `adopt` a physical ID, `retry` `{ attempts }` or a number, and `timeouts` `{ create, update, delete }` over the type's own (D40) |
| O24: outputs after an update | Known when the output echoes a prop or its type marks it stable, pending otherwise |
| O27: nondeterministic built-ins | Decided (D38): found by a scan of the source, or refused by plan mode where the call is made, and reported at plan as `E_NONDETERMINISTIC` with the call's line. Nothing is seeded |
| O29, O30: the local store | Decided (D38): `<root>/.thermite/`: state, locks, plans, plugin packs and the key. Consumer records are a file beside the producer's state |
| O31: `thermite.outputs` | Decided (D36, which Dax kept): `stage` is always written; leaving it out is `E_OPTION`. Before D36 it defaulted to the stage being planned |
| O32: physical names | Decided (D38): `<project>-<stage>-<component path>-<id>-<6 hex>`, cut to the type's limit |
| O33: effects | Decided (D38): `command.Command`, `http.Request` and `build.Build` ship with the binary (`plugins/README.md`). In a plan an effect is a create or an update like any resource. A build is skipped when its output on this machine is still its key's |
| O34: other commands | Decided (D38): `status`, `abort` and `secret set <name>`, which reads the value from stdin; `stage new`, `stage ls` and `stage rm` (D41, D44), and `reference`, which prints `docs/reference.md` (D43). `thermite schema` lists the pinned plugins with the names of their types, reads and components; with a plugin's or a type's name it prints the schema. No `search`, `check` or `test` |
| O35: `status` | Decided (D38): what `api.md` gives, with the stack's outputs, the deferred fields and the consumers |
| O38: refresh and deferred changes | Decided (D38): `--write` records the result. A driver's `apply` and `read` return `deferred`, the names of the props the platform accepted and hasn't applied, and the row keeps them |
| O39, O40: the standard library | O39 decided (D38): psychoscript-std's. O40 open past what it does: a secret comes in as a handle through `env.get` and `fs.read` with `{ secret: true }`, `fetch` with `seal`, `crypto.randomSecret` and `sign` with `seal`, and goes out as its bytes wherever a driver sends the handle |
| O41: shared plugin code | Decided (D38): a plugin carries a copy. An import stays inside the plugin's folder |
| O37: export | Answered for v1 (D38): `import` and `export` are rewritten before the VM sees them |
| Not in the design | `E_PENDING_MANGLED` is text a program built out of a placeholder, and `E_OBJECT_AS_TEXT` an object turned into text. `E_LOCK_FETCH` is a plugin source this version can't fetch |

## Measurements

From a debug build on one machine, so the ratios matter more than the numbers.

- The 58 scenarios run 547 thermite commands, 339 of them applies. Nineteen scenarios kill an apply or a destroy with `kill -9`; every one recovers by running the same command again, with nothing created twice.
- Of the cuts the runs hit, every boolean one continued in the same apply, because the outcome equalled a preview that was approved with the plan. The one cut that cost a second approval was the plain cut of 06-1 (I10).
- 10-3: a plan of 299 creates takes 0.1 s. Applying it takes 6 to 13 s and evaluates the program 90 to 220 times, once for every batch of calls that lands (D1). That is cheap at this size and grows with the square of the program. Most of the time goes to the local store, which rewrites a whole JSON file on every call.
