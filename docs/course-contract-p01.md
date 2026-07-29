# P01 完整协作项目课程契约

- 类型 / 前置：project / AC01。
- 目标：只复用既有课程命令，完成任务分析、恢复丢失提交、保护 WIP、创建任务分支、获取远端提交、形成精确本地提交、解决一次真实合并冲突、落实 review 修正、发布分支并创建附注版本标签。
- 初始状态：高级阶段结束分支位于项目基线并带三份精确 WIP；`HEAD@{1}` 指向已丢失的审计提交；课程专用本地 bare 远端 `project-origin/main` 比基线领先一个队友提交；课程元数据声明 Issue #21 与一条 changes-requested review；不存在 `project/p01`、`recovered/audit`、远端任务分支或 `v2.0.0`。
- 建议顺序：先 `git branch recovered/audit HEAD@{1}` 固定丢失提交；stash 当前 WIP；创建 `project/p01`；恢复 WIP 并提交 `feat: complete delivery workflow`；fetch 后 merge `origin/main`，把 `release.md` 解决为精确组合内容并提交 `merge: reconcile delivery release`；按 review 修改 `delivery.ts` 并提交 `fix: address delivery review`；push 任务分支；为最终提交创建 annotated tag `v2.0.0`。
- 目标状态：当前分支为 `project/p01` 且工作区、index、stash 均干净；`recovered/audit` 指向精确丢失提交；本地提交与队友提交形成精确双父 merge，review 修复是其唯一子提交；`project-origin/main` 保持队友提交，`project-origin/project/p01` 与本地任务分支同指最终修复；`v2.0.0` 是消息为 `Release 2.0.0` 的附注标签并指向最终修复；Issue、review 元数据未被篡改。
- 允许命令：`status`、`diff`、`log`、`show`、`reflog`、`branch`、`stash`、`switch`、`add`、`commit`、`fetch`、`merge`、`push`、`tag`。
- 命令门禁：分支名、stash 消息、提交标题、远端、push 目标、tag 参数和可写路径全部精确限制；禁止 force、删除引用及仓库逃逸参数。
- 恢复：只自动恢复可证明属于 P01 的精确初始或最终状态；任何未知同名分支/标签、额外 stash、课程外路径、非课程提交、远端引用竞争或未完成 merge 都保留现场并阻止重试。
- 题目 / 复习：不教授新命令；五题聚焦操作顺序、共享边界、双父 merge、review 追加修复与标签目标；知识题至少 80%。
- 完成：P01 是最终节点，不再解锁新课程。
