---
name: goal-creator
description: 当用户想把一个完整阶段或边界清楚的任务交给目标驱动执行，并需要可验证完成标准时使用。
---

# 自驱指令生成

## 核心

编写紧凑的 `/goal` 指令，明确目标、证据、约束和停止条件。由用户发送目标指令，代理不擅自启动自驱工作。

## 输入

- 当前 `DEV-PLAN.md` 阶段。
- 相关需求/设计上下文。
- 已知约束和验证命令。

## 产出

- 一条可供用户审阅的有边界 `/goal` 指令。

## 规则

- 指令要简洁，并以证据为中心。
- 完成标准必须能自我验证。
- 写明验证命令和必要审查门禁。
- 不把目标模式用于模糊产品决策或用户访谈。
- 长任务目标必须要求维护当前平台状态：Codex 用 `.codex/state/active-task.schema.json` 和 `.codex/state/active-task.json`，Claude Code 用 `.claude/state/active-task.schema.json` 和 `.claude/state/active-task.json`；阶段完成后更新，目标完成后删除。

## WorkBuddy 路径契约

- WorkBuddy 长任务目标使用 `.workbuddy/state/active-task.json` 和 `.workbuddy/state/active-task.schema.json`；阶段完成后更新状态，目标完成后仅删除活动状态，保留 schema。
- WorkBuddy 无模板 Hook，目标不得要求其它端的 evolution 信号或 `review-needed.flag`，不得伪造信号或 Hook 执行证据；手动建议可记录在现有项目文档或会话中，不新建 evolution 运行时。原三端行为不变。

## 检查清单

- [ ] 目标指令只有一个目标。
- [ ] 完成标准可衡量。
- [ ] 验证命令已写明。
- [ ] 边界和非目标明确。
- [ ] 长任务包含状态恢复与完成后清理要求。
