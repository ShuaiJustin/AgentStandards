# 七层能力路由

任务按最小充分能力组合执行，不为完整而启用所有层。

| 层级 | 能力 | 选择条件 |
| --- | --- | --- |
| 思考层 | Model、Agent、Planner、Sub-agent | 复杂拆解、专业角色或独立上下文能明显提高结果时 |
| 指令层 | Prompt、Instructions、Rules、Skills | 每个任务都先应用作用域内规则，再按描述选择 Skill |
| 知识层 | Context、Memory、RAG、Knowledge Base | 当前上下文不足，需要历史偏好或大型外部知识时 |
| 执行层 | Tools、MCP、API、Workflow、Hooks | 原生工具不能获得所需实时数据或执行外部动作时 |
| 协作层 | Orchestrator、Handoff、A2A、Queue | 子任务相互独立、需要角色隔离或跨阶段排队时 |
| 安全层 | Guardrails、Permissions、Sandbox、Human Approval | 所有外部写入、敏感数据和不可逆动作必须先经过 |
| 运维层 | State、Checkpoint、Tracing、Evals、Retry、Cache | 长任务、外部调用、发布和需要可恢复证据的任务 |

## 路由顺序

1. 分类任务、风险和事实来源。
2. 加载作用域内 Instructions、Rules 和匹配 Skills。
3. 先检测项目技术栈，再选择一个领域主 Skill；全栈任务最多增加两个辅助 Skill。
4. 对浏览器、数据库迁移或发布风险，按需选择 `browser-qa`、`database-reviewer` 或 `release-verifier` 独立审查，不让风险 Agent 与主 Skill 重复实现。
5. 优先使用当前 Context；Memory 只作辅助，RAG/知识库按需接入。
6. 原生 Tools 优先；只有外部实时数据或动作确有必要时才用 MCP/API。
7. 主代理能完成就不编排；独立或专业子任务才使用 Agent、Sub-agent、Handoff 或 Queue。
8. 在执行前确定 Permissions、Sandbox 和 Human Approval。
9. 长任务写 State/Checkpoint；外部动作留 Trace；完成前运行 Evals/验证。
10. Retry 只用于幂等、可逆且暂时性失败的操作；Cache 必须有失效策略。

## 领域分类与风险 Agent

领域路由遵循 `.agents/rules/domain-engineering.md`：前端使用 `frontend-engineering`，后端/API 使用 `backend-api-engineering`，数据库使用 `database-change-safety`，测试使用 `test-engineering`，交付使用 `delivery-operations`。纯设计、产品契约、Bug 排障和制品构建继续分别由 `design-maker`、`product-spec-builder`、`bug-fixer`、`release-builder` 负责，不因新增领域 Skill 而吞并既有边界。

风险 Agent 只在风险匹配时启用：浏览器行为和关键用户流交给 `browser-qa`，迁移、回填与生产数据风险交给 `database-reviewer`，发布和部署证据交给 `release-verifier`。Agent 默认只读审查；任何外部写入仍由主流程执行，并遵守 `.agents/rules/delivery-safety.md` 的环境确认和人工批准要求。

`task-skill-mapping.json` 负责场景到 Skill，`capability-architecture.json` 负责跨层能力选择。两者都只是路由契约；最终选择必须与当前项目事实和可用工具核对。
