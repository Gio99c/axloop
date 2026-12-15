#!/usr/bin/env bash
set -euo pipefail
mkdir -p .benchmarks
LOG=.benchmarks/setup.log
exec > >(tee -a "$LOG") 2>&1
command -v agent-progress >/dev/null && CLAUDE_CODE_SESSION_ID="${CODEX_THREAD_ID:-}" agent-progress start axloop-setup --pid $$ --log "$LOG" --eta 1m >/dev/null 2>&1 || true
revision=7fd85d71a4b60325c6585396ec4f48377d049838
root="$HOME/.cache/axloop"
mkdir -p "$root"
archive=$(mktemp "$root/miniwob.XXXXXX")
trap 'rm -f "$archive"' EXIT
curl -fsSL "https://codeload.github.com/Farama-Foundation/miniwob-plusplus/tar.gz/$revision" -o "$archive"
python3 - "$archive" <<'PY'
from pathlib import Path
import hashlib, sys
if hashlib.sha256(Path(sys.argv[1]).read_bytes()).hexdigest() != "89cc878fc4769d8815630f5367c5c53b0ad4ae0a98b6fa9663eba83cf99a3807":
    raise ValueError("Unexpected MiniWoB++ archive. Check the upstream revision before extracting.")
PY
tar -xzf "$archive" -C "$root"
uv run --python 3.11 --with playwright==1.44.0 playwright install chromium
