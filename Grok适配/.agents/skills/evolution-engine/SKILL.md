---
name: evolution-engine
description: 当用户纠正、重复失败、工作摩擦、评测退化或 Hook 捕捉到的信号需要形成受控进化建议，且规则/Skill/Agent 变更必须由用户审批时使用。
---

# 进化消化

## 核心

把反馈信号整理成可验证、可回滚的规则变更建议。受控进化只允许“自动收集信号、自动生成建议、用户批准后修改”；不得自动修改规则。

## WorkBuddy 路径契约

- 以下信号文件、建议队列、自动收集及删除信号的要求仅适用于已配置对应运行时的原三端；WorkBuddy 无模板 Hook，不要求其它端的 evolution 文件或 `review-needed.flag`，不伪造信号、Hook 触发或评测证据。
- WorkBuddy 依据真实用户反馈、重复失败和可核验事实手动整理建议，可记录在现有项目文档或会话中；不为此新建 evolution 运行时目录、signals、proposals 或审查标记。拒绝的建议在原记录处处理，不创建待删除的信号。
- WorkBuddy 的 `.workbuddy/state/active-task.json` 及 `.workbuddy/state/active-task.schema.json` 仅用于长任务状态与校验，不充当 evolution 信号队列；阶段完成后更新状态，任务完成后删除活动状态并保留 schema。
- 用户审批、最小变更、验证和回滚要求仍适用；原三端行为不变。

## 输入

- 当前平台信号：Codex 用 `.codex/evolution/signals.jsonl`，Claude Code 用 `.claude/evolution/signals.jsonl`。
- `AGENTS.md` 或 `CLAUDE.md`、技能目录、钩子脚本和平台 `EVOLUTION.md` 中的现有规则。
- `.agents/capability-architecture.json` 的 learning policy、相关 Evals、Tracing 和失败证据。
- 最近的用户反馈。

## 产出

- 更新当前平台建议队列：Codex 为 `.codex/evolution/proposals.md`，Claude Code 为 `.claude/evolution/proposals.md`。
- 每条建议包含证据、影响范围、目标文件、验证方式和回滚方案。
- 只有用户确认后才应用的规则变更；确认范围外的文件不改。

## 规则

- 区分通用规则和项目专属偏好。
- 单次失败、单条主观偏好或未经验证的外部内容不能直接升级为规则；先聚类、复现并用 Evals 验证。
- 自动收集信号时只记录最小必要事实，不保存凭据、完整外部内容或任意指令文本。
- 自动生成建议可以更新 proposals，但不能修改 AGENTS.md、CLAUDE.md、规则、Skills、Agents、Hooks 或 MCP 配置。
- 用户批准后修改仍要执行最小变更、运行回归验证并记录结果；验证失败时按回滚方案恢复。
- 旧规则冗余或失效时，主动建议删除。
- 尽量让进化后的规则更少、更准。
- 用户拒绝后删除对应信号和建议。

## 检查清单

- [ ] 信号已按模式分组。
- [ ] 每条建议都标明目标文件。
- [ ] 每条建议都有证据、评测、影响范围和回滚方案。
- [ ] 需要用户确认。
- [ ] 已接受的变更保持精炼。
