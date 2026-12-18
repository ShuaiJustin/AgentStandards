---
name: caveman-help
description: >
  Caveman 模式、技能和命令速查卡。一次性展示，不改变模式、不写状态文件。
  触发词：/caveman-help、caveman 帮助、caveman 有哪些命令、如何使用 caveman。
---

# Caveman 帮助

一次性展示本卡片。不要改变持久模式。

## 模式

| 模式 | 触发 | 作用 |
| --- | --- | --- |
| `lite` | `/caveman lite` | 去寒暄和套话，保留完整句子。 |
| `full` | `/caveman` | 默认。短句、片段、少铺垫。 |
| `ultra` | `/caveman ultra` | 极短，只留关键事实和下一步。 |
| `wenyan-lite` | `/caveman wenyan-lite` | 轻度文言压缩。 |
| `wenyan-full` | `/caveman wenyan` | 文言短句，压缩更强。 |
| `wenyan-ultra` | `/caveman wenyan-ultra` | 极限文言压缩。 |

## 技能

| 技能 | 触发 | 作用 |
| --- | --- | --- |
| `caveman` | `/caveman` | 回复压缩模式。 |
| `caveman-commit` | `/caveman-commit` | 简短 Conventional Commit。 |
| `caveman-review` | `/caveman-review` | 一行式代码审查意见。 |
| `caveman-compress` | `/caveman-compress <file>` | 压缩 Markdown/文本记忆文件。 |
| `cavecrew` | “使用 cavecrew” | 压缩输出的定位、编辑、审查子代理指南。 |

## 停用

说“停止 caveman”、“普通模式”、`stop caveman` 或 `normal mode`。

## 语言

保持用户主要语言。中文输入，中文短句。技术名词、命令、代码、错误字符串保持精确。
