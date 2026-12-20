# Codex Quota Gate · Windows preview

在 Codex 里按天分配剩余周额度。提醒使用量，超出预算 5 个百分点时请模型暂停，等你同意后再继续当前任务。
Pace a weekly Codex allowance by day. At five percentage points over budget, the hook asks the model to pause until you agree to continue the current task.

## 行为 / Behavior

北京时间每天首次有效读数决定日预算。周剩余除以剩余自然日，含今天和重置日，零点重置不计重置日。例：剩余 60% 分 4 天，今日消耗达到 15% 时提醒并继续，达到 20% 时请求暂停。
The first valid reading each Beijing day sets the budget. Divide remaining quota by calendar days including today and the reset date, excluding a midnight reset date. With 60% over four days, warn at 15% and request a pause at 20%.

提示使用中文，由模型执行。无法强制停机，无法中断正在运行的工具。仅有短周期或读取失败时提示并放行。暂未验证所有套餐和真实模型的暂停表现。
Prompts are in Chinese. Compliance depends on the model. Running tools are not interrupted. Short windows alone or read failures allow work to continue with a notice. Plan coverage and live pause behavior remain unverified.

## 安装 / Setup

需要 Windows、Node.js 24 和已登录的 Codex CLI。先用 Get-Command node,codex.exe 核实路径，确保宿主能从 PATH 启动可信的 codex.exe。在可写的专用目录运行，单账号使用。
Use Windows, Node.js 24 and a signed-in Codex CLI. Check paths with Get-Command node,codex.exe and make sure the host resolves a trusted codex.exe on PATH. Use a dedicated writable directory and one account.

备份 ~/.codex/hooks.json。替换下面两个命令中的示例绝对路径（用正斜杠，路径不含空格），已有事件请追加数组元素，保留其他设置。核对并信任这两项后开启新会话，检查模型是否收到 [额度]。卸载时仅移除添加的两项。
Back up ~/.codex/hooks.json. Replace both example commands with absolute paths using forward slashes and no spaces. Append entries to existing event arrays and retain other settings. Review and trust these two hooks, then check for [额度] in a fresh session. Remove only these entries to disable.

~~~json
{
  "hooks": {
    "UserPromptSubmit": [{"hooks":[{"type":"command","command":"<node.exe> <hook.mjs>","timeout":12}]}],
    "PostToolUse": [{"hooks":[{"type":"command","command":"<node.exe> <hook.mjs>","timeout":12}]}]
  }
}
~~~

已打开的桌面会话可能不会自动加载新 Hook。请在新会话中验证，必要时等工作结束后重启 Codex。
Existing desktop sessions may not load new hooks automatically. Check a fresh session and, if needed, restart Codex after active work finishes.

## 数据与开销 / Data and cost

插件读取事件类型，不保存消息。通过临时 Codex app-server 查额度，按需缓存 45 秒。state/baseline.json 保存当前基准、最近读数、时间和可用时的账号标识摘要。重置时间变化或已用下降会重建基准。切号和临时重置可能延迟发现。
The hook reads the event type without saving messages. It queries a temporary Codex app-server and caches results for 45 seconds on demand. state/baseline.json stores the baseline, latest reading, times and an account digest when available. A new reset time or lower usage rebases the day. Account changes and early resets may take time to detect.

## 测试 / Tests

在仓库根目录用 PowerShell 执行。第二项使用隔离配置、本地模拟响应和合成额度，在 state 下保留测试目录。
Run in PowerShell at the repository root. The second test uses isolated settings, a loopback mock and synthetic quota. It retains test directories under state.

~~~powershell
node test.mjs
node desktop.mjs (Get-Command codex.exe).Source
~~~

## 许可与署名 / License and attribution

Copyright © 2026 CNyaotian-Lunar · [MIT 许可证 / MIT License](LICENSE)
