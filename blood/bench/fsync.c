// Diagnostic runs only. Count and time the actual libc fsync calls of a CLI,
// including concurrent calls. Preserve return values and errno.
#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#include <unistd.h>

static _Atomic long calls, elapsed;
static int (*sync_file)(int);

__attribute__((constructor)) static void setup(void) {
    sync_file = dlsym(RTLD_NEXT, "fsync");
    if (!sync_file) _exit(125);
}

int fsync(int fd) {
    struct timespec start, end;
    if (clock_gettime(CLOCK_MONOTONIC, &start)) _exit(125);
    int result = sync_file(fd);
    int error = errno;
    if (clock_gettime(CLOCK_MONOTONIC, &end)) _exit(125);
    calls++;
    elapsed += (end.tv_sec - start.tv_sec) * 1000000000L + end.tv_nsec - start.tv_nsec;
    errno = error;
    return result;
}

__attribute__((destructor)) static void report(void) {
    FILE *out = fopen(getenv("BENCH_SYNC"), "w");
    if (!out) _exit(125);
    fprintf(out, "{\"fsync_calls\":%ld,\"fsync_ms\":%.6f}\n", calls, elapsed / 1e6);
    if (fclose(out)) _exit(125);
}
