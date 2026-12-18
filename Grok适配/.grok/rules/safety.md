# Grok 安全规则（软约束）

Grok 使用权限系统与 Hooks 拦截；本文件供主代理与用户审阅，**不是** Codex execpolicy 文件。

## 必须先确认

- 删除仓库/系统大范围文件、`rm -rf`、格式化、清空数据库
- `git push --force`、改写已发布历史、对 main/master/production/release 的 push
- 生产部署、IaC apply、云资源写入、密钥/凭据读取
- 修改 `.git/config`、全局 git hooks、系统服务

## Hooks 硬拦截（trusted 后）

| 事件 | 模式 | 作用 |
| --- | --- | --- |
| SessionStart | check-evolution / check-root-hygiene / task-state | 进化信号、根污染、任务状态 |
| PreToolUse | guard-root-write | 根目录污染写入 |
| PreToolUse | domain-agent-bash | browser-qa / release-verifier 危险 shell |
| PreToolUse | pre-commit | `GROK_VERIFY_CMD` 通过后才允许 git commit |
| PostToolUse | mark-review | 代码写入后打 review-needed.flag |
| PostToolUse | auto-push | 仅 `GROK_AUTO_PUSH=1` 且非保护分支 |
| UserPromptSubmit | feedback | 纠正信号写入 signals.jsonl |
| Stop | stop-gate | 未完成审查则 block 停止 |

## 环境变量

| 变量 | 默认 | 含义 |
| --- | --- | --- |
| `GROK_VERIFY_CMD` | 空（跳过） | commit 前验证命令 |
| `GROK_AUTO_PUSH` | 非 `1` | 提交成功后是否 push |
