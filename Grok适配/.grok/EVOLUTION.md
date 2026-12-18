# 受控进化（Grok 适配）

## 原则

- 自动：收集信号、整理证据、起草建议。
- 人工：逐条批准后才能改 `AGENTS.md`、Skill、Hook、Agent 或 MCP 配置。
- 禁止：无审批自改规则、静默扩大权限、在用户不知情时启用 MCP。

## 路径

| 文件 | 用途 |
| --- | --- |
| `.grok/evolution/signals.jsonl` | 用户纠正与摩擦信号（追加） |
| `.grok/evolution/proposals.md` | 待拍板建议 |
| 本文件 | 流程说明 |

## 建议必须包含

1. 现象与证据  
2. 影响范围  
3. 拟议变更  
4. 验证方式  
5. 回滚方式  

用户确认前只更新 proposals，不修改正式规则。
