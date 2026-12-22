---
name: caveman-compress
description: >
  用于压缩自然语言记忆文件，例如 CLAUDE.md、AGENTS.md、项目笔记、偏好说明、todo。
  保留技术实质、标题、代码块、路径、URL、命令和结构。触发词：/caveman-compress FILE、
  压缩记忆文件、压缩文档 token。
---

# Caveman Compress

压缩自然语言文件，减少后续输入 token。**默认输出到 `<filename>.compressed.md`，严禁未经用户明确确认直接覆盖原文件。**

> **外发数据警告**：`scripts/compress.py` 默认使用 `claude-sonnet-4-5`（Anthropic SDK 或 `claude --print`），**会把目标文件原始内容发送至外部 Anthropic API**。运行前必须确认文件不含任何凭据、私人记录、商业机密或未获授权外发的源码，并经用户明确同意。

> **依赖路径说明**：Claude Code 与 WorkBuddy 的短入口 stub 目录不含 `scripts/`；如需运行脚本，须使用 `.agents/skills/caveman-compress/` 完整目录。

## 适用文件

可压缩：

- `.md`
- `.txt`
- `.typ`
- `.typst`
- `.tex`
- 无扩展名的自然语言文件

不要压缩：

- 代码文件。
- JSON/YAML/TOML/env/lock 文件。
- shell、SQL、HTML、CSS、XML。
- `*.original.md` 备份文件。

## 执行方式

脚本位于本技能目录的 `scripts/`。

从包含本 `SKILL.md` 的目录运行：

```bash
python -m scripts "<absolute_filepath>"
```

流程：

1. 检测文件类型。
2. 压缩自然语言。
3. 验证标题、代码块、URL、路径、命令等是否保留。
4. 如验证失败，只做定点修复，最多重试 2 次。
5. 仍失败则报告错误，保持原文件不变。

## 必须原样保留

- fenced code block。
- 行内代码。
- URL 和 Markdown 链接。
- 文件路径。
- CLI 命令。
- 环境变量。
- API 名、库名、协议名、算法名。
- 日期、版本号、数字。
- Markdown 标题层级。
- 列表层级和表格结构。

## 压缩规则

- 删除寒暄、套话、重复表达。
- “为了能够”改成“为”。
- “你应该确保运行测试”改成“运行测试”。
- **保留边界用例和独特示例**，不盲目删去可能包含边界条件的不同示例；确属逐字重复时方可提示并经确认合并。
- 片段可接受，但不能造成顺序歧义。

## 边界

不确定某段是否为代码时，保持原样。
