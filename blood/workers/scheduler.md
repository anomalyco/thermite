# Apply scheduling on Blood 0.0.2

The coordinator owns the eval world, journal and dependency graph. It checkpoints
the ready changes together before sending any of them to workers. On the first
reply it also takes replies already available, checkpoints that group and evaluates
again immediately. Each checkpoint goes through `Store.save` once: one serial
increment and one backup of the preceding published version. A failed group
write stops dispatch and skips the final write. The workers share the synchronized
handle store, but each has its own plugin module cache and current plugin.

The lock has a separate blocking task for the whole locked apply, including plan
reads and a blocked `process.exec`. A `WaitFlag` wakes it on every exit before
unlock. Reproduce with `node blood/workers/scheduler-test.mjs blood/out/thermite`.
The command's child waits on a loopback HTTP response. The test watches the lease
advance past its initial expiry, starts a second writer, checks its diagnostic
and counts child requests before releasing the first.

## For Kit: transitive worker checks

Blood 0.0.2 (`cafc379c`), installed std-store, Linux x86-64. In a scratch package
named `probe`, with entry `probe.main` and the caps of `thermite/package.blood`,
run `blood build probe.main -o app`. The executable build matters: `blood check`
alone didn't catch the final wiring error in thermite.

```blood
namespace probe;

fn main() -> u8 { provide { std.sys.Host } { probe.run() } }
fn probe.run() -> u8 needs { std.sys.Process } {
    provide { std.tasks.Tasks = std.tasks.BlockingTasks } {
        scope {
            let task = fork { try std.sys.Process.run_status(std.sys.argv_command(["true"])) }
            let _ = std.tasks.Task.join(move task)
        }
    }
    0u8
}
```

- This gives `worker_violation: the worker reaches extern service std.WinEnvRawSys`
  on Linux. Even replacing the fork body with `std.sys.Process.pid()` gives the
  same error. The POSIX spawn path and getpid don't call a Windows service.
- Change the need to `std.sys.Env` and the body to `std.sys.Env.var("HOME")`:
  the error names `std.os.Argv`. The host does need the current process environment;
  a shareable read-only snapshot would be useful. It doesn't need argv.
- Move the scope into main under `provide { std.sys.Host, std.tasks.Tasks =
  std.tasks.BlockingTasks }`, removing the helper, and both build. Please check
  the difference in how the service bounds are propagated. The scheduler keeps
  the worker boundary explicit instead of depending on this difference.
- A helper needing the whole `std.sys.Host` also brings in `ZoneSys` and
  `TtySys` even if the driver doesn't use a terminal or timezone.

The original workaround in `apply_worker_host.blood` sent both environment
reads and process execution to the coordinator. Only environment reads still
use this channel. Since PsychoScript `7cfeb93`, drivers call
`ps.run_direct_cached` with `std.sys.ProcSys` supplied at the command root.
This lets workers run subprocesses over pipes on stock Blood 0.0.2.
`node blood/workers/exec-test.mjs blood/out/thermite` checks that two children
can rendezvous and a timed-out child is reaped with its journal intent retained.
