---
name: ponytail-help
description: >
  Ponytail 模式、技能和命令的快速参考卡。一次性展示，不是持久模式。触发词：/ponytail-help、
  "ponytail 帮助"、"ponytail 有哪些命令"、"如何使用 ponytail"。
---

# Ponytail 帮助

被调用时展示这张参考卡。一次性运行：不要改变模式，不要写 flag 文件，不要持久化任何状态。

## 强度

| 强度 | 触发方式 | 行为 |
|---|---|---|
| **轻量** | `/ponytail lite` | 构建用户要求的内容，但用一行指出更精简的替代方案。 |
| **完整** | `/ponytail` | 强制阶梯：不做未要求功能 -> 标准库 -> 平台原生 -> 单行可解 -> 最小实现。默认。 |
| **极限** | `/ponytail ultra` | 极限精简。先删再加。构建前挑战需求。 |

强度会持续到被修改或会话结束。

## 技能

| 技能 | 触发方式 | 作用 |
|---|---|---|
| **ponytail** | `/ponytail` | 精简模式本体。选择可工作的最简单方案。 |
| **ponytail-review** | `/ponytail-review` | 过度工程审查：`L42: yagni: factory 只有一个产品。直接内联。` |
| **ponytail-gain** | `/ponytail-gain` | 已测量影响计分卡：更少代码、更低成本、更快速度。 |
| **ponytail-help** | `/ponytail-help` | 本参考卡。 |

Codex 使用 `@ponytail`、`@ponytail-review` 和 `@ponytail-help`；Claude Code 和 OpenCode 使用上面的斜杠命令形式。OpenCode 提供 `/ponytail` 和 `/ponytail-review`。

## 停用

说 "停止 ponytail" 或 "普通模式"。随时可用 `/ponytail` 恢复。`/ponytail off` 也可用。

## 配置默认模式

默认模式是 `full`，每个会话自动激活。修改方式：

**环境变量**，优先级最高：

```bash
export PONYTAIL_DEFAULT_MODE=ultra
```

**配置文件**，`~/.config/ponytail/config.json`，Windows 为 `%APPDATA%\ponytail\config.json`：

```json
{ "defaultMode": "lite" }
```

设置为 `"off"` 可禁用会话启动时自动激活，需要时手动使用 `/ponytail`。

解析优先级：环境变量 > 配置文件 > `full`。

## 更新

启用自动更新一次即可：打开 `/plugin`，进入 Marketplaces，选择 ponytail，启用自动更新。Claude Code 会在启动时拉取新版本，提示时运行 `/reload-plugins`。手动刷新：`/plugin marketplace update ponytail`，然后 `/reload-plugins`。

如果 `/plugin` 无法识别，说明 Claude Code 版本过旧。更新它：`npm install -g @anthropic-ai/claude-code@latest`，或 `brew upgrade claude-code`，然后重启。其他宿主使用各自的更新流程。

## 更多

完整文档和示例：<SOURCE_REFERENCE>
