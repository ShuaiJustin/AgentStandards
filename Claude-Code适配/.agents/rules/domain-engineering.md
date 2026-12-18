# 领域工程路由

## 先检测技术栈

在选择领域 Skill 前，先读取项目清单、锁文件、构建配置、测试配置、数据库迁移目录和部署配置，确认实际语言、框架、包管理器、测试工具、数据存储与交付平台。不得只凭用户描述猜测技术栈，也不得为了套用 Skill 引入项目尚未采用的框架。

## Skill 与 Agent 选择

- 每个实现任务只选择一个主 Skill，由它拥有方案、代码修改和最终验证。
- 全栈任务可增加最多两个辅助 Skill；辅助 Skill 只补充跨领域契约或验证，不与主 Skill 重复实施同一改动。
- 风险 Agent 是独立审查者，不是第二个实现者。只有对应风险存在时才启用，并向主 Skill 返回证据、缺口和阻断项。

| 领域 | 主 Skill | 风险 Agent | 适用边界 |
| --- | --- | --- | --- |
| 前端 | `frontend-engineering` | `browser-qa` | 页面、组件、状态、可访问性和浏览器行为；涉及真实浏览器交互、响应式布局或关键用户流时由 `browser-qa` 独立验证 |
| 后端/API | `backend-api-engineering` | 无默认 Agent | 服务端实现、API 契约落地、认证授权、错误模型、兼容性和集成边界 |
| 数据库 | `database-change-safety` | `database-reviewer` | 查询、模式、迁移、回填和数据兼容；迁移或生产数据风险由 `database-reviewer` 只读审查 |
| 测试 | `test-engineering` | 无默认 Agent | 测试策略、测试基础设施、单元/集成/端到端覆盖和不稳定测试治理 |
| 交付 | `delivery-operations` | `release-verifier` | CI/CD、制品流、部署配置和运行验证；发布或部署前由 `release-verifier` 独立核验证据 |

## 既有 Skill 边界

- `design-maker` 负责视觉方向、设计稿和设计系统决策；纯设计任务不路由到 `frontend-engineering`。设计获批后，前端实现才由 `frontend-engineering` 接管。
- `product-spec-builder` 负责需求、验收标准和产品/API 契约定义；它不拥有生产代码实现。契约进入实现阶段后交给相应领域 Skill。
- `bug-fixer` 负责复现、根因定位和最小修复策略；需要领域代码修改时可作为主 Skill，并最多调用两个领域辅助 Skill，不把排障责任无条件转移给领域 Skill。
- `release-builder` 只负责构建、打包和制品验证。构建成功不代表已发布；发布、部署和生产变更由 `delivery-operations` 管理并遵守人工确认。

## 路由示例

- React 页面实现：主 Skill 为 `frontend-engineering`；关键浏览器流增加 `browser-qa`。
- API 与页面同时修改：根据主要风险选择一个主 Skill，另一个领域作为辅助 Skill；需要数据库变更时最多再增加 `database-change-safety`。
- 数据库迁移：主 Skill 为 `database-change-safety`，并由 `database-reviewer` 审查兼容、锁表、回滚和恢复证据。
- 测试失败排障：主 Skill 为 `bug-fixer`，`test-engineering` 只在测试策略或基础设施本身需要修改时辅助。
- 构建发布包：`release-builder` 负责制品；真正的发布或部署另行路由到 `delivery-operations` 和 `release-verifier`。
