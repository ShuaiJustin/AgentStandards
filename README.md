# AgentStandards

可移植开发规范导出，版本 **3.5.2-portable.3**，基于内容版本 3.5.2，导出日期 2026-12-21。

包含 Codex、Claude Code、Grok、WorkBuddy、DeepSeek Harness、Antigravity 六端安装适配，29 个共用核心 Skills、原有 Hook、安装与离线验证工具，以及五个 Orca 角色技能、脱敏角色规则、默认禁用的每周维护示例和通用经验。

## 迁移与兼容

内容版本沿用 3.5.2，适配器 ID、受管标记、环境变量及 `docs/ai-harness/` 路径保持兼容。移动或重命名套件后，先核对实际源根与客户端登记位置。旧入口如通过目录联接兼容，应确认它与新入口指向同一物理目录，避免将别名当成第二份源或重复更新。此导出不会创建联接或更改工作区绑定。

## 安装

在本套件根运行统一安装器，只向已授权且已存在的项目应用。先预览，再安装；保留项目自定义规则、客户端文件和未提交工作。

```text
node scripts/apply-to-project.cjs --target "<PROJECT_ROOT>" --adapters all --dry-run
node scripts/apply-to-project.cjs --target "<PROJECT_ROOT>" --adapters all
node scripts/apply-to-project.cjs --target "<PROJECT_ROOT>" --adapters codex
```

PowerShell 入口为 `scripts/apply-to-project.ps1`，参数为 `-Target`、`-Adapters`、`-DryRun`。安装后在项目根运行 `node .agents/scripts/check-installed-layout.cjs`。本套件移动后，可由调用进程设置 `HARNESS_KIT_ROOT` 为实际源根，供项目内更新器定位套件。

| 端 | 原生入口 | Hook 范围 |
| --- | --- | --- |
| Codex | AGENTS.md、.agents/skills、.codex | 随附模板，须实际客户端信任与取证 |
| Claude Code | CLAUDE.md、.claude/skills 引用共用正文 | 随附模板，须实际客户端信任与取证 |
| Grok | AGENTS.md、.agents/skills、.grok | 随附模板，须实际客户端支持与取证 |
| WorkBuddy | AGENTS.md、.workbuddy/skills 引用共用正文 | 不铺设 Hook |
| DeepSeek Harness | AGENTS.md、共用 Skills、.dsh/README.md | 不铺设 Hook |
| Antigravity | AGENTS.md、.agents/AGENTS.md、原生规则、共用 Skills | 不铺设 Hook |

MCP catalog 为空且默认关闭。外部选配包未随附，选配 manifest 的 packs 为空。自动推送仍需调用者明确启用对应环境变量；导入不会启用自动化、工作流、插件或个人设置。完整范围与排除见 `EXPORT-POLICY.md`，Orca 导入见 `Orca/README.md`，安装保护说明见 `应用到项目.md`。

离线验证运行 `node --test scripts/tests/*.test.cjs`、`python Orca/verify.py` 与 `python scripts/verify-portable-export.py`。这些检查不调用模型、真实账号或业务系统；真实客户端加载、原生 Hook、外部鉴权和生产验收须另行取证。
