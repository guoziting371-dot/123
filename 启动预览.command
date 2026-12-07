#!/bin/zsh
set -e
cd "$(dirname "$0")"
if [[ -x /Users/guoziting/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node ]]; then
  XK_NODE=/Users/guoziting/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node
else
  XK_NODE=$(command -v node)
fi
if [[ ! -d node_modules ]]; then
  echo '请先按README安装Node与pnpm，并在此目录运行pnpm install。'
  read 'reply?按回车退出'; exit 1
fi
if [[ ! -f .dev.vars ]]; then "$XK_NODE" scripts/setup-local.mjs; fi
if [[ ! -d .wrangler/state/v3/d1 ]]; then "$XK_NODE" scripts/import-local.mjs; fi
echo '本地预览即将启动：http://127.0.0.1:5173/'
echo '此终端保持打开；按Control+C停止。此地址仅本机可用。'
"$XK_NODE" scripts/run-framework.mjs dev
