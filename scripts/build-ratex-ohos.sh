#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CRATE_DIR="$ROOT/entry/src/main/cpp/ratex-ohos"
OUT_DIR="$ROOT/entry/libs/arm64-v8a"

DEVECO_HOME="${DEVECO_HOME:-/Applications/DevEco-Studio.app/Contents}"
OHOS_NDK="${OHOS_NDK:-$DEVECO_HOME/sdk/default/openharmony/native}"
LLVM_BIN="$OHOS_NDK/llvm/bin"

if [[ ! -x "$LLVM_BIN/aarch64-unknown-linux-ohos-clang" ]]; then
  echo "Missing OHOS NDK clang at $LLVM_BIN/aarch64-unknown-linux-ohos-clang" >&2
  exit 1
fi

export CARGO_TARGET_AARCH64_UNKNOWN_LINUX_OHOS_LINKER="$LLVM_BIN/aarch64-unknown-linux-ohos-clang"
export CARGO_TARGET_AARCH64_UNKNOWN_LINUX_OHOS_AR="$LLVM_BIN/llvm-ar"
export CC_aarch64_unknown_linux_ohos="$LLVM_BIN/aarch64-unknown-linux-ohos-clang"
export CXX_aarch64_unknown_linux_ohos="$LLVM_BIN/aarch64-unknown-linux-ohos-clang++"
export AR_aarch64_unknown_linux_ohos="$LLVM_BIN/llvm-ar"

echo "Running host unit tests for ratex-ohos..."
(cd "$CRATE_DIR" && cargo test)

echo "Building libratex_ohos.so for aarch64-unknown-linux-ohos..."
(cd "$CRATE_DIR" && RUSTFLAGS="-C link-arg=-Wl,-soname,libratex_ohos.so" cargo build --release --target aarch64-unknown-linux-ohos)

mkdir -p "$OUT_DIR"
cp "$CRATE_DIR/target/aarch64-unknown-linux-ohos/release/libratex_ohos.so" "$OUT_DIR/libratex_ohos.so"
"$LLVM_BIN/llvm-strip" --strip-unneeded "$OUT_DIR/libratex_ohos.so" || true
ls -lh "$OUT_DIR/libratex_ohos.so"
"$LLVM_BIN/llvm-readelf" -d "$OUT_DIR/libratex_ohos.so" | grep -E "NEEDED|SONAME" || true
