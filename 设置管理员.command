#!/bin/zsh
set -e
cd "$(dirname "$0")"
if [[ -x /Users/guoziting/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node ]]; then
  XK_NODE=/Users/guoziting/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node
else
  XK_NODE=$(command -v node)
fi
"$XK_NODE" scripts/setup-local.mjs --reset-admin
echo '完成后请重启预览服务；管理员入口为 /admin。'
read 'reply?按回车退出'
