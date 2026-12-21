#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
[[ ${1:-} == --bundle-lcms ]] || { printf '%s\n' 'Pass --bundle-lcms to explicitly embed Little CMS and static runtime code.' >&2; exit 2; }
mkdir -p .local
get() {
  local name=$1 hash=$2 url=$3
  if [[ ! -f .local/$name ]]; then
    curl -fsSL --retry 2 -o ".local/$name.part" "$url"
    mv -- ".local/$name.part" ".local/$name"
  fi
  printf '%s  %s\n' "$hash" ".local/$name" | sha256sum --check
}
get lcms2-2.20.tar.gz 18ff5504fa9cc8a2b1f3591180d90ead16c8a2ea78e530523b46eab70e1ca6b9 https://github.com/mm2/Little-CMS/releases/download/lcms2.20/lcms2-2.20.tar.gz
get wasi-sdk.tar.gz b761e3a0721dbae9c09a0059e5fdb2bf917d1b4a8a7b430fb3b5aafb0984b2c4 https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-34/wasi-sdk-34.0-x86_64-linux.tar.gz
wasiLibc=https://raw.githubusercontent.com/WebAssembly/wasi-libc/2e6fb9d8ee0cdf9e431fbcabe8af3115de000a13
get wasi-libc.LICENSE 2711a8b5a5cdfef0e639f96c1aca12ae23d7d64a02d0507f1bdf14d2b27bbc3a "$wasiLibc/LICENSE"
get wasi-LICENSE-APACHE-LLVM 268872b9816f90fd8e85db5a28d33f8150ebb8dd016653fb39ef1f94f2686bc5 "$wasiLibc/LICENSE-APACHE-LLVM"
get wasi-LICENSE-APACHE a60eea817514531668d7e00765731449fe14d059d3249e0bc93b36de45f759f2 "$wasiLibc/LICENSE-APACHE"
get wasi-LICENSE-MIT 23f18e03dc49df91622fe2a76176497404e46ced8a715d9d2b67a7446571cca3 "$wasiLibc/LICENSE-MIT"
get cloudlibc.LICENSE c8b789cf5a746611e6300a0cc7750dbf92b61912a709d04e639245f7290656d0 "$wasiLibc/libc-bottom-half/cloudlibc/LICENSE"
get fts.COPYING 55af87e4017668f54467a3380e7ebbac5e672d8c763bfe95e6fc882a6fdc4046 "$wasiLibc/fts/musl-fts/COPYING"
get dlmalloc.c 9e7ce51d813331ae87ef235f6ca2d5ce2167692e30bb51a173513e3754a67f8f "$wasiLibc/dlmalloc/src/malloc.c"
get musl.COPYRIGHT b870108ec5e7790e9f9919064f1b9421d62d5f9b0e6c230c6adf7ea2da62e97b "$wasiLibc/libc-top-half/musl/COPYRIGHT"
get llvm.LICENSE 1a8f1058753f1ba890de984e48f0242a3a5c29a6a8f2ed9fd813f36985387e8d https://raw.githubusercontent.com/llvm/llvm-project/895aa2c896ada719451be2e3673c83da8ddf1141/compiler-rt/LICENSE.TXT
for archive in lcms2-2.20.tar.gz wasi-sdk.tar.gz; do tar -xzf ".local/$archive" -C .local; done
wraps=()
for x in time fopen remove fclose fread fwrite fseek ftell fprintf abort __assert_fail; do wraps+=(-Wl,--wrap="$x"); done
.local/wasi-sdk-34.0-x86_64-linux/bin/clang -D CMS_NO_PTHREADS=1 -Oz -mexec-model=reactor \
  -I.local/lcms2-2.20/include bridge.c no-host.c .local/lcms2-2.20/src/*.c "${wraps[@]}" \
  -Wl,--fatal-warnings,--strip-all,--initial-memory=4194304,--max-memory=4194304,-z,stack-size=131072 \
  -Wl,--export=convert,--export=engine_version,--export=profile_ptr,--export=input_ptr,--export=output_ptr \
  -o .local/lcms.wasm
node assemble.mjs "$@"
