# 历史整理阶段课程契约

本文件固定 H01–HC01 的端到端课程契约。动态提交 ID 通过课程引用访问，题目不把某次运行产生的哈希当成固定答案。

## H01 定位历史变化

- 类型 / 前置：operation / GHC01。
- 学习目标：用 `git log` 按作者、路径和内容筛选历史；用 `git show` 检查提交；用 `git blame` 定位行来源。
- 情境：价格规则经历功能、文档和修复三次提交，需要定位 `pricing-rules.md` 中企业折扣上限的来源。
- 允许命令：`status`、`log`、`show`、`blame`。
- 初始状态：课程分支包含精确的三提交线性历史，工作区干净；提交作者、标题、父节点、文件集合和 blob 固定。
- 目标状态：HEAD、index、worktree、课程分支及三条课程状态引用与开始时完全一致；五道知识题至少答对四道。
- 提交：`feat: add pricing rules`、`docs: explain discount policy`、`fix: cap enterprise discount`；作者分别为 Lin、Maya、Lin。
- 干扰：`release-notes.md` 只在文档提交中出现，用于检验路径筛选。
- 恢复：只读课程若任何引用、对象或工作区发生变化则拒绝自动修复；重新开始不会 reset 用户状态。
- 复习：`log --author`、`log -- <path>`、`log -S`、`show`、`blame -L`，每步包含典型输出和解释。
- 首次诊断：不参与；真实命令检索能力不能由选择题可靠替代。
- 解锁：H02。

## H02 摘取指定提交

- 类型 / 前置：operation / H01。
- 学习目标：用 `git cherry-pick` 把另一分支的单个修复复制到当前分支，理解新提交与来源提交具有不同父节点和 ID。
- 情境：`fix/checkout-rounding` 包含一个经过验证的结算修复，当前 `main` 只需要这一项修复。
- 允许命令：`status`、`log`、`show`、`cherry-pick`。
- 初始状态：当前分支为 `main`；修复分支比课程基线多一个 `fix: round checkout totals` 提交；工作区干净。
- 目标状态：`main` 相对基线恰好新增一个提交；标题、补丁、普通文件 mode 和 `checkout.ts` 原始 blob 精确；父节点为基线；来源分支不移动；工作区干净。
- 干扰：来源提交同时存在于命名分支，但 `main` 不得合并该分支或产生双父提交。
- 知识题：来源提交是否移动、父节点关系、冲突边界、检查命令、何时适用；至少 80%。
- 恢复：仅当当前分支、课程引用及基线后的提交都只触及 `checkout.ts` 时，才允许回到基线并建立新 attempt；否则保留现场。
- 复习：检查来源提交、摘取、静默/成功输出、核对新提交与来源分支。
- 首次诊断：不参与。
- 解锁：H03。

## H03 整理本地提交

- 类型 / 前置：operation / H02。
- 学习目标：发布前用真实 `git rebase -i --autosquash` 把 `fixup!` 提交合入目标提交并保持职责顺序。
- 情境：本地任务历史依次包含功能提交、文档提交和一个针对功能的 `fixup!` 提交。
- 允许命令：`status`、`log`、`show`、`rebase`。
- 初始状态：课程基线后精确三次本地提交；工作区干净且没有 upstream 发布证据。
- 交互策略：服务端只对 H03/HC01 的 `rebase -i --autosquash` 注入受控 `GIT_SEQUENCE_EDITOR=true`；Git 自身生成并执行 todo，其他 rebase 形式不获得该环境。
- 目标状态：基线后恰好两个提交，顺序为 `feat: add invoice formatter`、`docs: explain invoice formatter`；父链、文件集合、最终 blob 与普通文件 mode 精确；旧 fixup 提交不再位于课程分支历史；工作区干净。
- 知识题：改写边界、autosquash 匹配、提交 ID、冲突处理、发布前适用性；至少 80%。
- 恢复：只允许恢复由课程三次提交或目标两次提交构成的精确历史；检测到额外提交、额外路径、rebase 中间态或课程外修改时停止。
- 复习：todo 的 pick/fixup 语义、`--autosquash`、`--continue/--abort` 边界和发布前限制。
- 首次诊断：不参与。
- 解锁：HC01。

## HC01 历史整理挑战

- 类型 / 前置：challenge / H03。
- 学习目标：只复用 H01–H03 命令，从修复分支选择正确提交，并把本地 fixup 历史整理成可审查顺序。
- 情境：当前发布分支有功能、文档和 fixup 三次提交；`rescue/payment-null` 分支另有必须进入发布线的空值修复。
- 允许命令：`status`、`log`、`show`、`blame`、`cherry-pick`、`rebase`。
- 初始状态：课程基线后的三次本地提交与独立修复分支均精确，工作区干净。
- 目标状态：发布分支相对基线恰好三个提交：整理后的功能、文档、摘取的空值修复；每个父节点、标题、文件集合、blob、mode 精确；修复来源分支不移动；工作区干净。
- 知识题：五道综合判断题至少 80%。
- 恢复：仅接受课程声明路径、来源分支和两种精确历史阶段；其他状态原样保留。
- 复习：从检索候选、检查补丁、摘取到 autosquash 和最终图核对的完整闭环。
- 首次诊断：不参与；挑战不能被诊断跳过。
- 解锁：A01。
