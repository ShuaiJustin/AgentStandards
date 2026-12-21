# Orca 五角色可移植模板

版本 3.5.2-portable.3。五份角色技能各自独立，roles 中的 SOUL.md 是从五份正式角色规则提取并脱敏的可移植模板。它们不包含真实 Bot 标识、项目清单、记忆、会话、MCP 配置或账号，不能据此推定任何当前 Bot 已加载。

| 角色 | 唯一 Skill | 职责 |
| --- | --- | --- |
| 规则学习 | orca-rule-learning-delta | 规则学习与每周维护 |
| 协调审计 | orca-evidence-audit | 日常总入口与交付推进 |
| 产品调研 | orca-product-research-spec | 产品调研与前置契约 |
| 全栈交付 | orca-fullstack-repro-deliver | 全栈交付与日常快车道 |
| 独立验收 | orca-acceptance-release-gate | 只读独立实测与分级放行 |

日常由协调审计与全栈交付两角色推进。未经用户确认的需求、范围、优先级或方案（含新项目、改版、重理需求、偏离返工），先由协调审计交产品调研出待拍板稿并呈用户拍板后再开工。单模块明确小修且未触发独立送验条件，正反自动化回归和真实自验通过即可直结。里程碑合拢、跨模块、数据迁移或结构变更、权限鉴权、核心交互或体验改版、正式发版前及指定送验，均在自验后交独立验收。仅致命 P0 立即叫停或退回，其余 P1 测完本轮攒批修、只封一包，P2 带清单放行。单任务满 30 分钟无有效产物或实测证据先报检查点暂停；连续返工超过 2 次或累计派单超过 3 次仍无可运行新构建，停止追加验证，提交缩减范围方案或两个选项供决策。

先在本地副本核准角色、项目、权限、模型和输入来源，合并所需角色正文到导入者自己的正式 SOUL。保留现有规则与授权；不得覆盖已有身份或长期记忆。role.example.json 与 projects.example.json 默认禁用且项目为空；它们是文档数据，不是 Orca 原生配置导入接口。

安装器只处理明确选择的一份技能及已存在的 skills 目录，不调用 Orca 或修改默认设置：

```text
node Orca/install-skill.cjs list
node Orca/install-skill.cjs plan --skill orca-rule-learning-delta --skills-dir "<SKILLS_ROOT>"
node Orca/install-skill.cjs install --skill orca-rule-learning-delta --skills-dir "<SKILLS_ROOT>" --receipt "<EXTERNAL_RECEIPT_FILE>"
node Orca/install-skill.cjs rollback --skill orca-rule-learning-delta --skills-dir "<SKILLS_ROOT>" --receipt "<EXTERNAL_RECEIPT_FILE>"
```

回执须位于 skills 和本包之外。内容冲突、后续编辑或新增文件会阻止覆盖与回滚，已有相同技能不被接管。安装目录须先由导入者核准实际实体位置；不要把已有别名路径当作自动发现证据。

automations 中仅有默认禁用的每周一 09:00（北京时间）轻量维护示例。阅读 notes/weekly-maintenance.md 后，导入者自行在 Orca 核准时间和授权范围，再手动创建自己的自动化；本导出不调用创建或启用命令，不修改现有自动化。通用经验位于 notes/development-knowledge.md。

离线运行 `python Orca/verify.py` 验证五个独立包、哈希、计划零写入、幂等、冲突与精确回滚。新会话中的真实发现、自然触发、模型路由及任务完成须分别验收。
