---
name: ponytail-gain
description: >
  以紧凑计分卡展示 Ponytail 的已测量影响：更少代码、更低成本、更快速度，数据来自基准测试中位数。
  这是一次性展示，不是持久模式，也不是当前仓库的节省数。触发词：/ponytail-gain、
  "ponytail gain"、"what does ponytail save"、"show ponytail impact"、"ponytail scoreboard"。
---

# Ponytail 收益

被调用时展示这张计分卡。一次性运行：不要改变模式，不要写 flag 文件，不要持久化任何状态。

这些数字是已发布基准测试的中位数，覆盖 5 个日常任务：邮箱验证器、防抖、CSV 求和、倒计时器、限流器；覆盖 3 个模型：Haiku、Sonnet、Opus。它们是测量值，不是根据当前仓库计算的值。来源：`benchmarks/` 和 README。

## 计分卡

渲染纯 ASCII 条形图。条形长度表示测量范围，标签承载精确数字：

```text
  ponytail 收益                     基准测试中位数 / 5 个任务 / 3 个模型

  代码行数        无技能     ####################  100%
                  ponytail  ##..................   6-20%   -80-94%
  成本            无技能     ####################  100%
                  ponytail  #####...............  23-53%   -47-77%
  速度            ponytail  快 1.3-2 倍

  当前仓库：  /ponytail-debt  （已延期的捷径）
              /ponytail-audit （仍可删除的内容）
```

## 诚实边界

这些是基准测试中位数，不是当前仓库数字。绝不要输出当前仓库节省了多少行或多少 token 这类数字，因为未构建版本从未写出来，真实仓库里没有可相减的基线。当前仓库唯一真实的数字来自 `/ponytail-debt`，也就是计数后的台账；本卡片只能指向它，不能编造收益。

## 边界

一次性展示。不编辑文件，不改变模式。用户说 "stop ponytail" 或 "normal mode" 时恢复普通模式。
