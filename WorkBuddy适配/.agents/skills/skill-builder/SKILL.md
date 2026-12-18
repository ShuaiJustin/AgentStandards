---
name: skill-builder
description: 当现有技能无法覆盖高频重复工作，并且用户已批准创建或修订项目技能时使用。
---

# 技能生成

## 核心

只有当重复工作需要可复用的过程知识时，才创建新技能。优先改进现有技能，而不是新增。

## 输入

- 已批准的进化建议或用户明确请求。
- 高频任务示例。
- 现有技能列表。

## 产出

- 新建或修订的 `SKILL.md`。
- 同步的 `agents/openai.yaml` 和 `.agents/evals/skill-routing.json` 路由场景。
- 仅在必要时附带 `references`、`scripts` 或模板。

## 规则

- 技能名称使用小写短横线格式。
- 文件头元数据只包含 `name` 和 `description`。
- `description` 字段要描述触发条件，不描述执行过程。
- 正文保持精炼。
- 不创建不会被技能直接使用的额外文档。
- 项目技能放入 `.agents/skills/<skill-name>/SKILL.md`；插件对外技能放入 `skills/<skill-name>/SKILL.md`。不要把技能草稿、README、示例输出或临时验证文件散落在根目录。
- 每个 Skill 都要在 `.agents/evals/skill-routing.json` 中提供至少 3 个自然语言正向触发和 2 个带 owner 的负向路由场景。
- 先记录无 Skill 或旧 Skill 的失败行为，再修改 Skill；机械约束优先写验证脚本，不写成冗长说明。
- 修改后运行 `node .agents/scripts/validate-template.mjs --write-metadata` 同步元数据，再运行无参数验证命令。

## 检查清单

- [ ] 现有技能无法覆盖该重复工作。
- [ ] 名称有效。
- [ ] 触发描述具体。
- [ ] 正文足够轻。
- [ ] 技能文件位于正确目录，未创建无关 README、草稿或一次性文件。
- [ ] 基本文件头元数据校验通过。
- [ ] `agents/openai.yaml` 与 Skill 一致，默认提示显式包含 `$skill-name`。
- [ ] 正向、负向和描述碰撞评测通过。
