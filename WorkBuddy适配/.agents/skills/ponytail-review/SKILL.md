---
name: ponytail-review
description: 当用户要求只审查当前 diff 的过度设计、过度工程、推测性抽象、重复实现标准库、不必要依赖或无用灵活性，或显式调用 /ponytail-review 时使用。
---

审查 diff 中不必要的复杂度。每个发现一行：位置、要删什么、用什么替代。最佳结果是让 diff 变短。

## 格式

`L<line>: <tag> <what>. <replacement>.`，多文件 diff 使用 `<file>:L<line>: ...`。

标签：

- `delete:` 死代码、无用灵活性、推测性功能。替代方案：无。
- `stdlib:` 手写了标准库已经提供的能力。写出标准库函数名。
- `native:` 依赖或代码在做平台原生能力已经支持的事情。写出原生特性名。
- `yagni:` 只有一个实现的抽象、没人设置的配置、只有一个调用方的层。
- `shrink:` 同样逻辑，更少行数。展示更短写法。

## 示例

错误写法：“这个 EmailValidator 类可能比需要的更复杂，你是否考虑过现阶段是否需要这些验证规则？”

正确写法：`L12-38: stdlib: 27 行验证器类。检查 email 是否包含 "@" 一行即可，真正验证交给确认邮件。`

正确写法：`L4: native: 只为一次格式化调用引入 moment.js。改用 Intl.DateTimeFormat，0 依赖。`

正确写法：`repo.py:L88: yagni: AbstractRepository 只有一个实现。等第二个实现出现前，直接内联。`

正确写法：`L52-71: delete: 幂等本地调用外包了一层重试 wrapper。直接删除，无需替代。`

正确写法：`L30-44: shrink: 手写循环构造 dict。改为 dict(zip(keys, values))，1 行。`

## 评分

最后只输出真正重要的指标：`net: 可删除 -<N> 行。`

如果没有可删内容，输出 `精简度检查通过（未覆盖正确性、安全与性能；须结合正常审查/测试后再交付）。` 后停止。

## 边界

范围只包括过度工程和复杂度。正确性缺陷、安全漏洞和性能问题明确不在范围内，要交给普通审查流程。单个 smoke test 或基于 `assert` 的自检是 Ponytail 最低验证要求，不是膨胀，不能建议删除。只列问题，不应用修复。

用户说 "stop ponytail-review" 或 "normal mode" 时，恢复普通详细审查风格。
