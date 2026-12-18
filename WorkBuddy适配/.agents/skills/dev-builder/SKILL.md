---
name: dev-builder
description: 当需求、设计和计划已经确认，需要开始编码，按 Product-Spec.md、Design-Brief.md 和 DEV-PLAN.md 实现限定范围，并在完成前提供验证证据、检查 git 变更范围、防止误提交 AI 本地配置或过程文档时使用。
---

# 开发执行

## 核心

只实现当前限定任务。编辑前重读相关文档，然后按明确完成标准推进。

## 输入

- 当前 `DEV-PLAN.md` 阶段或任务。
- `Product-Spec.md`。
- 相关的 `Design-Brief.md` 和设计产物。
- 现有代码库。

## 产出

- 代码变更。
- 当需求或设计变化时，同步文档更新。
- 验证证据。

## 规则

- 按主要变更面加载一个领域主 Skill：UI 使用 `frontend-engineering`，API/服务使用 `backend-api-engineering`，Schema/迁移使用 `database-change-safety`，测试策略使用 `test-engineering`，CI/部署/可观测性使用 `delivery-operations`。
- 全栈任务最多再加载两个与当前变更直接相关的辅助 Skill，不得全量加载所有领域 Skill。
- 删除或重命名共享代码前先全局搜索。
- 优先复用已有组件、样式、工具函数和接口。
- 不做假按钮、假数据或装饰性不可用界面。
- 没有当前验证输出，不得宣称完成。
- 新增或生成文件前先判断归属目录；找不到合适目录时优先复用项目已有约定，仍不明确再询问用户。
- 收尾前清理调试脚本、临时测试、草稿文档、一次性导出、缓存文件和放错位置的产物。
- 收尾前必须检查 `git status --short`。若 AI 本地配置/过程文档（如 `AGENTS.md`、`CLAUDE.md`、`.agents/`、`.codex/`、`.claude/`、`skills/`、`hooks/`、`commands/`、`assets/`、`Product-Spec.md`、`Design-Brief.md`、`DEV-PLAN.md`、`使用说明.md`、`PONYTAIL-LICENSE`、`CAVEMAN-LICENSE`）、README、许可证、根目录说明文档或 `.gitignore` 出现在变更中，先暂停并向用户确认，不得擅自提交或声称可提交。
- 本地忽略 AI 模板文件时优先使用 `.git/info/exclude`；不要为了本地配置修改 `.gitignore`。已跟踪文件需要取消跟踪时，必须先说明 `git rm --cached` 会产生索引删除/变更并取得确认。

## WorkBuddy 路径契约

- WorkBuddy 长任务读取并核对 `.workbuddy/state/active-task.json`，按 `.workbuddy/state/active-task.schema.json` 维护状态；每完成一个阶段更新，任务完成后仅删除活动状态并保留 schema，短任务不创建多余状态。
- WorkBuddy 收尾将 `.workbuddy/` 纳入上述 AI 本地配置变更范围与本地忽略检查，不得擅自提交。
- WorkBuddy 无模板 Hook，不要求其它端的 evolution 文件或 `review-needed.flag`，不伪造信号、Hook 执行或验证证据。手动进化建议可记录在现有项目文档或会话中，不新建 evolution 运行时；原三端行为不变。

## 检查清单

### 基础检查
- [ ] 已重读相关文档。
- [ ] 已按主要变更面选择一个领域主 Skill；全栈任务的辅助 Skill 不超过两个且都与变更直接相关。
- [ ] 范围匹配当前任务。
- [ ] 合理复用了现有模式。
- [ ] 新增或生成的文件已按用途放入对应目录，未在根目录留下零散产物。
- [ ] 临时脚本、临时测试、草稿文档、一次性导出和缓存文件已清理。
- [ ] 已检查 `git status --short`，未把 AI 本地配置、过程文档、README、许可证、根目录说明文档或 `.gitignore` 误纳入变更。
- [ ] 已包含验证命令输出。

### SOLID原则快速检查

**单一职责原则 (S)**
- [ ] 每个新增类/模块职责单一明确
- [ ] 类名准确反映其唯一职责

**开闭原则 (O)**
- [ ] 新功能通过扩展实现而非修改现有代码
- [ ] 依赖抽象接口而非具体实现

**里氏代换原则 (L)**
- [ ] 子类可以安全替换父类
- [ ] 没有违反父类契约

**接口隔离原则 (I)**
- [ ] 接口设计足够小且专注
- [ ] 没有强迫类实现不需要的方法

**依赖倒置原则 (D)**
- [ ] 高层模块不直接依赖低层模块
- [ ] 使用了依赖注入或接口抽象
