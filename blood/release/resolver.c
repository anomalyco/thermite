// A static glibc executable can still dlopen the host's NSS modules, pulling
// in a second libc. Use the two backends linked into glibc itself instead.
#include <nss.h>
#include <stdio.h>
#include <stdlib.h>

__attribute__((constructor)) static void standalone_resolver(void) {
    if (__nss_configure_lookup("hosts", "files dns") != 0) {
        fputs("thermite: cannot initialize the static files/dns resolver\n", stderr);
        exit(EXIT_FAILURE);
    }
}
