# .workbuddy 运行时说明

本目录是 AgentStandards 的 WorkBuddy 端运行时。安装器（apply-to-project）只管理本目录中属于模板的文件；WorkBuddy 客户端也会在 `.workbuddy/` 下写入自己的会话数据（如 memory/），两者互不覆盖。

## 目录内容

| 路径 | 用途 |
| --- | --- |
| `skills/<name>/SKILL.md` | WorkBuddy 项目级技能发现入口，引用 `.agents/skills/<name>/SKILL.md` 唯一正文 |
| `state/active-task.schema.json` | 长任务活动状态 schema（active-task.json 按需创建，完成后移除） |
| （客户端自建）`memory/` 等 | WorkBuddy 会话数据，不属于模板，更新器不触碰 |

## 技能发现

- WorkBuddy 按项目级 `.workbuddy/skills/*/SKILL.md` 发现技能；入口正文指向 `.agents/skills/`，技能实际内容、脚本与参考资料以正文目录为准。
- 入口与正文不一致时以 `.agents/skills/` 为准，重新运行安装器修复。
- 技能触发遵循 `.agents/task-skill-mapping.json` 与 `.agents/KNOWLEDGE_INDEX.md` 路由约定。

## Hook 与 MCP

- 本端不铺设 Hook 文件：模板的 hook-runner 机制面向 Claude Code / Grok 客户端。WorkBuddy 的 hooks 由用户在客户端自行配置，文件存在不代表已启用。
- MCP 为用户级 `~/.workbuddy/mcp.json`；候选、最小权限与人工审批要求见 `.agents/rules/mcp.md` 与 `.agents/mcp/catalog.json`，写入配置前须经用户确认。

## 校验

```text
node .agents/scripts/check-installed-layout.cjs "<项目根>" workbuddy
```

检查规则入口、技能入口与正文一致性、状态 schema。静态布局通过不代表客户端已加载技能，仍需在实际会话中核对。
