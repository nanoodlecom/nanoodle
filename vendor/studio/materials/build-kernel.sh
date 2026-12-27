#!/bin/sh
# Rebuild optional WebAssembly SIMD support without a C runtime.
set -eu
cd "$(dirname "$0")"
clang=${CLANG:-clang-19}
if [ -z "${CLANG:-}" ] && ! command -v clang-19 >/dev/null 2>&1; then
    clang=clang
fi
linker=${WASM_LD:-wasm-ld}
if [ -z "${WASM_LD:-}" ] && ! command -v wasm-ld >/dev/null 2>&1; then
    if command -v wasm-ld-19 >/dev/null 2>&1; then
        linker=wasm-ld-19
    elif command -v rustc >/dev/null 2>&1; then
        for candidate in "$(rustc --print sysroot)"/lib/rustlib/*/bin/gcc-ld/wasm-ld; do
            if [ -x "$candidate" ]; then linker=$candidate; break; fi
        done
    fi
fi
obj=$(mktemp ./conv-XXXXXX.tmp)
trap 'rm -f "$obj" "$obj.wasm"' EXIT HUP INT TERM
"$clang" --target=wasm32-unknown-unknown -msimd128 -O3 -ffreestanding -nostdlib -c conv.c -o "$obj"
"$linker" -O3 --no-entry --strip-all --export=conv --export-memory --max-memory=134217728 "$obj" -o "$obj.wasm"
node -e 'const fs=require("node:fs"); console.log(JSON.stringify({wasm:fs.readFileSync(process.argv[1]).toString("base64")}))' "$obj.wasm" > conv.json
