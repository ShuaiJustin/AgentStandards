# DeepSeek Harness 项目适配

使用 DeepSeek Harness 打开目标项目根目录。默认规则加载器读取根 AGENTS.md，技能加载器发现 .agents/skills/<name>/SKILL.md。项目级自检运行：

```powershell
node .agents/scripts/check-installed-layout.cjs "." dsh
```

静态校验通过后，在新 DSH 会话中核对项目规则和技能发现。模板安装只写项目文件，DSH profile 与插件由使用者单独管理。

DeepSeek Harness dsh-v0.3.0-rc.3 上游默认启用 CUA。模板只维护项目规则，不改变宿主自带工具、profile 或个人配置；请按实装版本和会话工具核对能力，REA 与 dsh-purge 仍按下方可选约定管理。

## 可选插件

- **REA** 是可选逆向分析 MCP，默认关闭。DSH 可通过第三方适配插件接入上游 REA；启用前审阅依赖、权限及分析目标授权，验证后锁定版本。 [REA 上游](<SOURCE_REFERENCE>) · [DSH 适配插件](<SOURCE_REFERENCE>)
- **dsh-purge** 默认不安装。它会修改本机 DSH 的提示词和运行策略。需要用于授权测试时，由使用者在独立测试环境核对宿主版本、补丁影响及回滚方法，再按上游说明操作。 [dsh-purge 上游](<SOURCE_REFERENCE>)
