// Linux. Fork from a tiny address space: forking directly from Node can
// make the parent's RSS the child's high-water mark before exec.
#include <stdio.h>
#include <sys/resource.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

static double now(void) {
    struct timespec t;
    if (clock_gettime(CLOCK_MONOTONIC, &t)) _exit(125);
    return t.tv_sec + t.tv_nsec / 1e9;
}

static double ms(struct timeval time) {
    return time.tv_sec * 1000.0 + time.tv_usec / 1000.0;
}

int main(int argc, char **argv) {
    if (argc < 2) return 125;
    double start = now();
    pid_t pid = fork();
    if (pid < 0) return 125;
    if (!pid) {
        close(3);
        execv(argv[1], argv + 1);
        perror("execv");
        _exit(126);
    }
    int status;
    struct rusage usage;
    if (wait4(pid, &status, 0, &usage) != pid) return 125;
    double elapsed = now() - start;
    if (!WIFEXITED(status)) {
        fprintf(stderr, "signal %d\n", WTERMSIG(status));
        return 125;
    }
    if (WEXITSTATUS(status)) return WEXITSTATUS(status);
    return dprintf(3, "{\"wall_ms\":%.6f,\"peak_rss_kib\":%ld,\"user_ms\":%.6f,\"system_ms\":%.6f}\n",
                   elapsed * 1000, usage.ru_maxrss, ms(usage.ru_utime), ms(usage.ru_stime)) < 0 ? 125 : 0;
}
