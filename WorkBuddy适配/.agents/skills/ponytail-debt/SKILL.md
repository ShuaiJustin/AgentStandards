---
name: ponytail-debt
description: >
  收集代码库中所有 `ponytail:` 注释，形成债务台账，让 Ponytail 留下的有意捷径和延期项被跟踪，
  避免“以后再说”变成永远不做。用户说“ponytail debt”“/ponytail-debt”
  “ponytail 延后了什么”“列出捷径”“ponytail ledger”或“我们标记了哪些以后处理”时使用。
  只生成一次性报告，不修改文件。
---

每个有意的 Ponytail 捷径都应该用 `ponytail:` 注释标记，并写明上限和升级路径。本技能把它们收集到一个台账里，避免延期项悄悄变成永久状态。

## 扫描

在仓库里搜索注释标记，跳过 `node_modules`、`.git` 和构建产物：

`grep -rnE '(#|//) ?ponytail:' .`  如果技术栈使用其他注释前缀，也要加入。

每个命中是一条台账记录。使用注释前缀可以排除只是提到该约定的普通说明文字。

## 输出

按文件分组，每个标记一行：

`<file>:<line>, <简化了什么>. ceiling: <写明的上限>. upgrade: <重新审视的触发条件>.`

约定是 `ponytail: <ceiling>, <upgrade path>`，因此直接从注释中提取上限和重新审视触发条件。需要负责人时，可额外使用 `git blame -L<line>,<line>`。

标出腐化风险：任何没有写明升级路径或触发条件的 `ponytail:` 注释，都打上 `no-trigger` 标签，这类最容易悄悄烂掉。

最后输出 `<N> 个标记，<M> 个缺少触发条件。` 如果没有发现，输出 `没有 ponytail: 债务。台账干净。`

## 边界

只读取和报告，不修改文件。若用户要求持久化，再把台账写入文件，例如 `PONYTAIL-DEBT.md`。一次性运行。用户说 "stop ponytail-debt" 或 "normal mode" 时恢复普通模式。
