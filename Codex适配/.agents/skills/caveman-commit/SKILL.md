---
name: caveman-commit
description: >
  用于生成简短、准确的提交信息。触发词：commit message、写提交信息、生成提交信息、
  /caveman-commit、/commit。遵守 Conventional Commits，主题尽量不超过 50 字符。
---

# Caveman Commit

只生成提交信息，不执行 `git commit`，不暂存文件，不 amend。

## 规则

主题格式：

```text
<type>(<scope>): <imperative summary>
```

- `scope` 可选。
- 类型：`feat`、`fix`、`refactor`、`perf`、`docs`、`test`、`chore`、`build`、`ci`、`style`、`revert`。
- 用祈使语气：`add`、`fix`、`remove`。
- 主题尽量 ≤50 字符，硬上限 72。
- 主题不加句号。
- 跟随项目已有大小写风格。

正文只在必要时写：

- 非显而易见的原因。
- breaking change。
- 数据迁移。
- 安全修复。
- 回滚说明。
- issue/PR 引用。

不要写：

- “This commit...”
- “I/we...”
- “Generated with...”
- 文件名复述。
- 没有项目信息支持的 AI attribution。

## 输出

只输出可直接使用的提交信息代码块。

示例：

```text
feat(api): add GET <PROJECT_ROOT>

Mobile client needs profile data without the full user payload
to reduce cold-launch bandwidth.

Closes #128
```
