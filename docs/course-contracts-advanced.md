# 高级操作阶段课程契约

## A01 临时保存工作

- 类型 / 前置：operation / HC01。
- 目标：使用 `git stash push -u -m "wip: inventory filter"` 保存跟踪与未跟踪的课程修改，切换到 `hotfix/a01` 检查状态，再回到 `advanced/a01` 并 `stash pop` 恢复。
- 初始状态：`advanced/a01` 上 `inventory.ts` 有精确工作区修改，`inventory.test.ts` 未跟踪；`hotfix/a01` 修改同一路径，直接切换会被 Git 拒绝。
- 目标状态：回到 `advanced/a01`；两份未完成修改按原字节恢复；stash 列表为空；HEAD 不移动；reflog 精确证明曾切换到 hotfix 并返回；无额外路径或提交。
- 允许命令：`status`、`diff`、`stash`、`switch`、`log`。
- 恢复：仅接受课程两路径、两分支、空 stash 或一条精确课程 stash；其他 stash、路径、提交或分支移动均保留并阻止恢复。
- 题目 / 复习：`-u`、`-m`、list/show/pop/apply、冲突与分支边界；至少 80%，不参与首次诊断。
- 解锁：A02。

## A02 标记版本

- 类型 / 前置：operation / A01。
- 目标：区分轻量标签和附注标签，为课程声明的发布提交创建 annotated tag。
- 初始状态：`advanced/a02` 工作区干净；课程发布提交由稳定引用 `refs/github-learning-lab/releases/A02` 指向；不存在 `v1.0.0`。
- 目标状态：`refs/tags/v1.0.0` 是 tag 对象而非 commit 对象；tagger、消息 `Release 1.0.0`、目标提交、目标 tree 与课程引用精确；分支、HEAD 和工作区不变；无额外课程标签。
- 允许命令：`status`、`log`、`show`、`tag`。
- 恢复：只有课程标签不存在或完全精确时允许重试；同名未知标签绝不覆盖。
- 题目 / 复习：轻量与附注对象差异、`-a`、`-m`、目标修订、发布标签不可随意移动；至少 80%，不参与首次诊断。
- 解锁：A03。

## A03 用 reflog 找回提交

- 类型 / 前置：operation / A02。
- 目标：从引用移动事故中用 `git reflog` 定位仍存在但不再由分支指向的提交，并创建恢复分支。
- 初始状态：`advanced/a03` 已从精确丢失提交 reset 回课程基线；`HEAD@{1}` 精确指向丢失提交；工作区干净；无 `recovered/inventory`。
- 目标状态：新分支 `recovered/inventory` 指向精确丢失提交；当前 `advanced/a03`、HEAD、index 和工作区不移动；丢失提交标题、父节点、文件、blob 与 mode 精确。
- 允许命令：`status`、`log`、`show`、`reflog`、`branch`。
- 恢复：只删除课程创建且仍指向精确丢失提交的恢复分支；其他同名或额外引用保留并阻止重试。
- 题目 / 复习：reflog 是本地引用日志、保留期、`HEAD@{n}`、创建分支恢复可达性；至少 80%，不参与首次诊断。
- 解锁：AC01。

## AC01 高级操作挑战

- 类型 / 前置：challenge / A03。
- 目标：只复用 A01–A03 命令，在并行工作情境中保存 WIP、恢复丢失提交并为精确发布提交创建附注标签。
- 初始状态：挑战分支有两份精确 WIP；独立提交仅存在于 reflog 的稳定课程位置；发布目标无标签。
- 目标状态：WIP 在原分支完整恢复且 stash 为空；`recovered/release-note` 指向精确丢失提交；annotated tag `v1.1.0` 的对象、消息 `Release 1.1.0` 和目标精确；reflog 证明完成过安全切换；无额外引用、提交或文件。
- 允许命令：`status`、`diff`、`stash`、`switch`、`log`、`show`、`reflog`、`branch`、`tag`。
- 恢复：逐项验证 stash、分支、标签和路径所有权；任何未知同名引用、额外 stash、额外提交或课程外修改都会停止。
- 题目 / 复习：综合决策顺序和共享边界；至少 80%，挑战不参与首次诊断。
- 解锁：P01。
