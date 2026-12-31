#!/bin/sh
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null || { echo "Node.js 22+ lazımdır: https://nodejs.org"; exit 1; }
mkdir -p data
DEMO_PURCHASES="${DEMO_PURCHASES:-1}" exec node --disable-warning=ExperimentalWarning dist/server.mjs
