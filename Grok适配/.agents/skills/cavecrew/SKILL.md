---
name: cavecrew
description: >
  用于决定是否派发压缩输出子代理。适合代码定位、1-2 文件小改、diff 审查等会产生大量上下文的任务。
  触发词：use cavecrew、派发子代理、节省上下文、压缩子代理输出。
---

# Cavecrew 子代理指南

Cavecrew 是 Caveman 风格子代理组合：少输出、文件路径优先、结果可直接消费。目标是减少子代理结果注入主上下文的 token。

## 选择规则

| 任务 | 使用 |
| --- | --- |
| 查找定义、调用点、引用点 | `cavecrew-investigator` |
| 明确 1-2 文件小改 | `cavecrew-builder` |
| 审查 diff、分支或单文件 | `cavecrew-reviewer` |
| 新功能、3+ 文件、跨模块重构 | 主线程或项目常规开发流程 |
| 需要解释方案、权衡、教学 | 普通审查/主线程 |

## 输出契约

`cavecrew-investigator`：

```text
path:line — `symbol` — 短说明
totals: 2 defs, 5 refs.
```

`cavecrew-builder`：

```text
path:line-range — 改动摘要。
verified: <实际执行的构建/测试命令与结果；未运行须明写 NOT RUN 及原因>
```

`cavecrew-reviewer`：

```text
path:line: 严重: 问题。修复。
totals: 1 严重, 2 风险.
```

## 边界

- **禁止把“重读代码”当验证**；改了可执行逻辑须附真实命令/测试结果或明写未运行。
- 当前环境无 `cavecrew-*` 子角色（如 `WorkBuddy`、`Antigravity`、`DeepSeek-Harness`）时，直接由主线程单人执行，不得因缺子角色失败或悬空派发。
- 子代理输出给主线程看，不一定给用户直接看；交付给用户前可转成正常中文。
- 安全警告、不可逆操作、可能误读的步骤必须恢复完整表达。
- 不把 5 文件重构硬塞给 `cavecrew-builder`。
