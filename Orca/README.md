# Orca 六角色可移植模板

版本 3.5.2-portable.1。六份角色技能各自独立，roles 中的 SOUL.md 是从六份正式角色规则提取并脱敏的可移植模板。它们不包含真实 Bot 标识、项目清单、记忆、会话、MCP 配置或账号，不能据此推定任何当前 Bot 已加载。

| 角色 | 唯一 Skill | 主要产物 |
| --- | --- | --- |
| 规则学习 | orca-rule-learning-delta | 来源与增量决策表、冲突及恢复依据 |
| 协调审计 | orca-evidence-audit | 声明与证据差异、纠偏与独立复验 |
| 产品调研 | orca-product-research-spec | 有来源的选型、状态契约和独立通过线 |
| 全栈交付 | orca-fullstack-repro-deliver | 根因、修复前后复现及工程自验 |
| 独立验收 | orca-acceptance-release-gate | 真实结果、证据分层、缺陷与放行裁决 |
| 旧新迁移 | orca-legacy-migration-reconcile | 旧新业务矩阵、迁移对账与差异复验 |

先在本地副本核准角色、项目、权限、模型和输入来源，合并所需角色正文到导入者自己的正式 SOUL。保留现有规则与授权；不得覆盖已有身份或长期记忆。role.example.json 与 projects.example.json 默认禁用且项目为空；它们是文档数据，不是 Orca 原生配置导入接口。

安装器只处理明确选择的一份技能及已存在的 skills 目录，不调用 Orca 或修改默认设置：

```text
node Orca/install-skill.cjs list
node Orca/install-skill.cjs plan --skill orca-rule-learning-delta --skills-dir "<SKILLS_ROOT>"
node Orca/install-skill.cjs install --skill orca-rule-learning-delta --skills-dir "<SKILLS_ROOT>" --receipt "<EXTERNAL_RECEIPT_FILE>"
node Orca/install-skill.cjs rollback --skill orca-rule-learning-delta --skills-dir "<SKILLS_ROOT>" --receipt "<EXTERNAL_RECEIPT_FILE>"
```

回执须位于 skills 和本包之外。内容冲突、后续编辑或新增文件会阻止覆盖与回滚，已有相同技能不被接管。安装目录须先由导入者核准实际实体位置；不要把已有别名路径当作自动发现证据。

automations 中仅有默认禁用的每日学习示例。阅读 notes/daily-learning.md 后，导入者自行在 Orca 核准时间和授权范围，再手动创建自己的自动化；本导出不调用创建或启用命令，不修改现有自动化。通用经验位于 notes/development-knowledge.md。

离线运行 `python Orca/verify.py` 验证六个独立包、哈希、计划零写入、幂等、冲突与精确回滚。新会话中的真实发现、自然触发、模型路由及任务完成须分别验收。
