# Codex Quota Gate · Windows preview · v1.0.1

在 Codex 里按天分配剩余周额度。提醒使用量，超出预算 5 个百分点时请模型暂停，等你同意后再继续当前任务。若确认比直接完成小请求更费额度，模型可直接完成，工作量超出预期时再暂停说明。
Pace a weekly Codex allowance by day. At five percentage points over budget, the hook asks the model to pause until you agree to continue the current task. The model may handle a small request directly if asking costs more, then pause and explain if the work grows beyond expectations.

## 行为 / Behavior

北京时间每天首次有效读数决定日预算。周剩余除以剩余自然日，含今天和重置日，零点重置不计重置日。例：剩余 60% 分 4 天，今日消耗达到 15% 时提醒并继续，达到 20% 时请求暂停。
The first valid reading each Beijing day sets the budget. Divide remaining quota by calendar days including today and the reset date, excluding a midnight reset date. With 60% over four days, warn at 15% and request a pause at 20%.

提示使用中文，由模型执行。无法强制停机，无法中断正在运行的工具。仅有短周期或读取失败时沿用当日尚未过期的提醒，无可用读数时提示并放行。暂未验证所有套餐和真实模型的暂停表现。
Prompts are in Chinese. Compliance depends on the model. Running tools are not interrupted. On short-window-only responses or read errors, the hook reuses a valid alert from today. Without one, it reports the gap and allows work to continue. Plan coverage and live pause behavior remain unverified.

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

## 升级 / Upgrade

旧版可能在周已用回落或重置时间变化时把当天累计清零，导致漏报。建议升级。等当前工具结束，备份安装目录及 state，在原目录一起更新 hook.mjs、gate.mjs 和 quota.mjs，保留 state。新会话中核对读数。旧快照可直接读取，已丢失的累计无法自动恢复。
Earlier builds could lose daily usage when weekly usage fell or the reset timestamp changed, delaying alerts. Update after active tools finish. Back up the install directory including state, replace hook.mjs, gate.mjs and quota.mjs together in place, keep state and check readings in a fresh session. Existing snapshots load directly. Previously lost usage cannot be reconstructed automatically.

## 数据与开销 / Data and cost

同一天、同一账号、同一周周期按最高已用值计算消耗，周剩余显示最新读数。例如周已用从 20% 升到 28%，短暂退到 27% 再到 30%，累计仍为 10 个百分点。退款或提前重置可能暂时高估。旧重置点前一分钟若观察到疑似下周的读数，跨过原定时间并确认新周期后才采用候选基准。
Within each day, account and weekly window, daily usage tracks the peak while weekly remaining reflects the latest reading. If weekly usage moves from 20% to 28%, dips to 27% and reaches 30%, daily usage is still ten points. Refunds or early resets may temporarily overstate usage. A possible new week in the last minute is confirmed only after the scheduled reset.

通过临时 Codex app-server 取数。单账号缓存 45 秒，首次切换可能延迟识别。同日识别多个账号后每次重新读取，身份不明时沿用超支最多的有效读数。建议每个账号使用独立安装目录。
A temporary Codex app-server reads quota. A 45-second cache can delay detection of the first account switch. Once multiple accounts are seen that day, each event queries again. Uncertain identity then uses the valid snapshot closest to or furthest over budget. Prefer separate installations per account.

插件只读取事件类型，不保存聊天内容。state/baseline.json 保存基准、峰值、时间和账号摘要。state/baseline.json.audit.jsonl 记录采样、账号摘要前缀、异常与计算出的提醒等级，不代表模型已执行。按北京时间在采样时保留最近七个自然日。请勿分享 state。
Only the event type is read from hook input. No chat content is saved. state/baseline.json stores baselines, peaks, times and account digests. state/baseline.json.audit.jsonl records samples, digest prefixes, anomalies and calculated alert levels. It cannot verify model compliance. Sampling keeps the latest seven Beijing calendar days. Keep state private.

## 测试 / Tests

在仓库根目录用 PowerShell 执行。第二项使用隔离配置、本地模拟响应和合成额度，在 state 下保留测试目录。
Run in PowerShell at the repository root. The second test uses isolated settings, a loopback mock and synthetic quota. It retains test directories under state.

~~~powershell
node test.mjs
node desktop.mjs (Get-Command codex.exe).Source
~~~

## 许可与署名 / License and attribution

Copyright © 2026 CNyaotian-Lunar · [MIT 许可证 / MIT License](LICENSE)
