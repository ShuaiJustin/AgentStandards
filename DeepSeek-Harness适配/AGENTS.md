## DeepSeek Harness

- 从项目根目录打开工作区。项目规则以 AGENTS.md 为入口，技能正文由 DeepSeek Harness 从 .agents/skills/ 发现。
- 按 .agents/KNOWLEDGE_INDEX.md 与 .agents/task-skill-mapping.json 选择本次任务所需技能，优先复用项目已有命令与依赖。
- 执行前核对工作目录、授权和操作影响；完成前运行与变更范围匹配的验证并报告结果。
- MCP 候选默认关闭。按 .agents/rules/mcp.md 审阅来源、工具权限和数据边界。平台接入说明见 .dsh/README.md。
