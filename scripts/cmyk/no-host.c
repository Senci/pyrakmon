#include <stdio.h>
#include <stdint.h>
#include <time.h>

// Only the virtual sRGB profile header timestamp needs a clock. It does not
// participate in the transform. All retained file/error paths trap locally.
time_t __wrap_time(time_t *out) { if (out) *out = 0; return 0; }
#define TRAP(result, name, args) result __wrap_##name args { __builtin_trap(); }
TRAP(FILE *, fopen, (const char *name, const char *mode))
TRAP(int, remove, (const char *name))
TRAP(int, fclose, (FILE *f))
TRAP(size_t, fread, (void *buf, size_t size, size_t count, FILE *f))
TRAP(size_t, fwrite, (const void *buf, size_t size, size_t count, FILE *f))
TRAP(int, fseek, (FILE *f, long offset, int whence))
TRAP(long, ftell, (FILE *f))
TRAP(int, fprintf, (FILE *f, const char *format, ...))
TRAP(void, abort, (void))
TRAP(void, __assert_fail, (const char *a, const char *b, int c, const char *d))

// Resolve libc's remaining WASI references inside the module. The build
// rejects any actual imports (including new ones after a toolchain change).
#define WASI_TRAP(result, name, args) \
    result __imported_wasi_snapshot_preview1_##name args { __builtin_trap(); }
WASI_TRAP(int, clock_time_get, (int id, uint64_t precision, int out))
WASI_TRAP(int, fd_close, (int fd))
WASI_TRAP(int, fd_prestat_get, (int fd, int out))
WASI_TRAP(int, fd_prestat_dir_name, (int fd, int out, int size))
WASI_TRAP(int, fd_seek, (int fd, uint64_t offset, int whence, int out))
WASI_TRAP(int, fd_write, (int fd, int vec, int count, int out))
WASI_TRAP(void, proc_exit, (int status))
