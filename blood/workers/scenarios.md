# Worker report: the scenarios on the Blood binary

Branch `blood-scenarios`, from dev. The scenarios and the model's own checks, run end to end on the Blood binary built
from dev at 200ae263 (psychoscript 67404d3, the shared World and type data), on the real runtime, with no tape:

```sh
export TMPDIR=$PWD/target/tmp && mkdir -p $TMPDIR
cargo build -p thermite -p thermite-scenarios
(cd blood && blood build thermite.main -o out/thermite)
./target/debug/thermite-scenarios --bin blood/out/thermite --work target/scenarios-blood
```

`--work` keeps the Blood runs out of `target/scenarios`, where the Rust runs go. A wrapper given as `--bin` that logged
each invocation confirmed that the runner drives `blood/out/thermite` for every command, with THERMITE_RUNTIME_TAPE
unset. The Rust binary is only the comparator: RESULTS.md is its result.

## Result

**58 scenarios: 52 pass, 6 out of v1, 0 design gaps, 0 engine gaps; 4 model checks: 4 hold; 0 did not run as
specified**: RESULTS.md's result, mark for mark. It held on every run on 67404d3 (three, one of them on dev's build).

**Blood-side findings: none.** No scenario or model check needed a fix in thermite's Blood code, and none turned up a
Blood bug. What failed before 67404d3 was the runtime's, and PARITY.md records it.

## Speed

Nothing timed out (the runner's limit is 120 s a command). The run on dev's build took 4 min at a load average near 90
on this machine; its slowest: 10-3 61 s, 09-5 7.7 s, 10-2 7 s. Timings on a loaded machine say little; the release timings are in
workers/bridge.md.

## The table

| # | Scenario | Mark | Result | Time (loaded) | Cause |
|---|---|---|---|---|---|| 00-1 | 00-model/1-authoring-errors | passes | as specified | 1.4 s | — |
| 00-2 | 00-model/2-pending-values | passes | as specified | 2.5 s | — |
| 00-3 | 00-model/3-plugin-contract | passes | as specified | 1.6 s | — |
| 00-4 | 00-model/4-secret-handles | passes | as specified | 1.5 s | — |
| 01-1 | 01-migrations/1-migrate-then-deploy | passes | as specified | 3.9 s | — |
| 01-2 | 01-migrations/2-expand-contract | passes | as specified | 0.8 s | — |
| 01-3 | 01-migrations/3-half-applied-ddl | passes | as specified | 2.8 s | — |
| 01-4 | 01-migrations/4-private-vpc-runner | passes | as specified | 2.1 s | — |
| 01-5 | 01-migrations/5-deploy-requests | passes | as specified | 1.4 s | — |
| 01-6 | 01-migrations/6-shared-database | out-of-v1 | as specified | 2.6 s | — |
| 02-1 | 02-rollouts/1-lambda-canary | passes | as specified | 0.9 s | — |
| 02-2 | 02-rollouts/2-ecs-rolling | passes | as specified | 3.6 s | — |
| 02-3 | 02-rollouts/3-codedeploy-blue-green | passes | as specified | 4.8 s | — |
| 02-4 | 02-rollouts/4-workers-gradual | passes | as specified | 1.8 s | — |
| 02-5 | 02-rollouts/5-pipeline-bake-abort | out-of-v1 | as specified | 2.9 s | — |
| 03-1 | 03-containers-k8s/1-build-ecr-fargate | passes | as specified | 4.5 s | — |
| 03-2 | 03-containers-k8s/2-eks-in-one-program | passes | as specified | 1.9 s | — |
| 03-3 | 03-containers-k8s/3-helm-crds-operators | out-of-v1 | as specified | 1.4 s | — |
| 03-4 | 03-containers-k8s/4-nodegroup-replace | passes | as specified | 3.3 s | — |
| 03-5 | 03-containers-k8s/5-gitops-handoff | passes | as specified | 1.5 s | — |
| 04-1 | 04-frontends-edge/1-atomic-static-deploy | passes | as specified | 4.5 s | — |
| 04-2 | 04-frontends-edge/2-nextjs-opennext | passes | as specified | 4.9 s | — |
| 04-3 | 04-frontends-edge/3-preview-deploys | passes | as specified | 4.5 s | — |
| 04-4 | 04-frontends-edge/4-durable-objects | passes | as specified | 1.4 s | — |
| 04-5 | 04-frontends-edge/5-link-canary-rollback | passes | as specified | 4.3 s | — |
| 04-6 | 04-frontends-edge/6-volatile-reads | passes | as specified | 0.5 s | — |
| 05-1 | 05-environments/1-pr-previews | passes | as specified | 3.7 s | — |
| 05-2 | 05-environments/2-artifact-promotion | passes | as specified | 2.8 s | — |
| 05-3 | 05-environments/3-cross-stack-refs | passes | as specified | 2.3 s | — |
| 05-4 | 05-environments/4-multi-account-org | passes | as specified | 3.0 s | — |
| 05-5 | 05-environments/5-backend-bootstrap | out-of-v1 | as specified | 2.4 s | — |
| 05-6 | 05-environments/6-monorepo-multi-region | passes | as specified | 3.0 s | — |
| 06-1 | 06-secrets-certs-dns/1-acm-dns-validation | passes | as specified | 2.9 s | — |
| 06-2 | 06-secrets-certs-dns/2-wildcard-dns01 | passes | as specified | 1.4 s | — |
| 06-3 | 06-secrets-certs-dns/3-cross-account-delegation | passes | as specified | 1.1 s | — |
| 06-4 | 06-secrets-certs-dns/4-password-rotation | passes | as specified | 2.0 s | — |
| 06-5 | 06-secrets-certs-dns/5-kms-keys-grants | passes | as specified | 1.2 s | — |
| 06-6 | 06-secrets-certs-dns/6-oauth-app-credentials | passes | as specified | 3.4 s | — |
| 07-1 | 07-stateful-data/1-pending-maintenance | passes | as specified | 1.1 s | — |
| 07-2 | 07-stateful-data/2-major-upgrade | passes | as specified | 1.1 s | — |
| 07-3 | 07-stateful-data/3-destructive-replace | passes | as specified | 1.6 s | — |
| 07-4 | 07-stateful-data/4-restore-from-backup | passes | as specified | 5.4 s | — |
| 07-5 | 07-stateful-data/5-brownfield-import | passes | as specified | 4.0 s | — |
| 07-6 | 07-stateful-data/6-retained-resources | out-of-v1 | as specified | 2.0 s | — |
| 08-1 | 08-event-driven/1-sqs-lambda-dlq | passes | as specified | 2.5 s | — |
| 08-2 | 08-event-driven/2-sns-sqs-grant-ordering | passes | as specified | 1.4 s | — |
| 08-3 | 08-event-driven/3-symmetric-url-cycle | passes | as specified | 1.0 s | — |
| 08-4 | 08-event-driven/4-stripe-webhook-secret | passes | as specified | 3.7 s | — |
| 08-5 | 08-event-driven/5-step-functions | passes | as specified | 1.7 s | — |
| 08-6 | 08-event-driven/6-cross-account-backbone | passes | as specified | 3.3 s | — |
| 09-1 | 09-saas/1-stripe-catalog | passes | as specified | 6.0 s | — |
| 09-2 | 09-saas/2-github-repo-secrets | passes | as specified | 5.1 s | — |
| 09-3 | 09-saas/3-vercel-cloudflare-domain | passes | as specified | 5.3 s | — |
| 09-4 | 09-saas/4-sso-two-phase | passes | as specified | 6.2 s | — |
| 09-5 | 09-saas/5-neon-planetscale-flags | passes | as specified | 7.7 s | — |
| 09-6 | 09-saas/6-slack-app-notify | passes | as specified | 6.2 s | — |
| 10-1 | 10-operations/1-drift | passes | as specified | 4.8 s | — |
| 10-2 | 10-operations/2-kill-9-resume | passes | as specified | 7.0 s | — |
| 10-3 | 10-operations/3-long-creates-throttling | passes | as specified | 61.0 s | — |
| 10-4 | 10-operations/4-concurrent-agents | passes | as specified | 4.0 s | — |
| 10-5 | 10-operations/5-destroy-dependencies | passes | as specified | 4.0 s | — |
| 10-6 | 10-operations/6-lost-state | out-of-v1 | as specified | 1.1 s | — |

00-1 to 00-4 are the model checks; the rest are the 58 scenarios.
