interface ReviewSection {
  title: string;
  paragraphs?: string[];
  commands?: Array<{ command: string; description: string }>;
}

interface ReviewContent {
  title: string;
  principle: string;
  sections: ReviewSection[];
  example: {
    context: string;
    steps: Array<{ command: string; output: string; explanation: string }>;
  };
}

const reviews: Record<string, ReviewContent> = {
  D01: {
    title: 'Git 的四层状态模型',
    principle: 'Git 的大多数命令，都可以理解为在工作区、暂存区、本地仓库和远端仓库之间移动或比较快照。',
    sections: [
      { title: '四层分别保存什么', paragraphs: ['工作区是你正在编辑的文件；暂存区是下一次提交的候选快照；本地仓库保存已经提交的历史；远端仓库用于共享这些提交。'] },
      { title: '常见移动方向', commands: [
        { command: 'git add <路径>', description: '工作区 → 暂存区' },
        { command: 'git commit', description: '暂存区 → 本地仓库' },
        { command: 'git push', description: '本地仓库 → 远端仓库' }
      ] }
    ],
    example: { context: '你修改了 README.md，希望把它分享给协作者。', steps: [
      { command: 'git add README.md', output: '(无输出)', explanation: 'git add 成功时通常没有输出；README.md 的当前内容已经复制到暂存区。' },
      { command: 'git commit -m "docs: update readme"', output: '[main 7ac21f3] docs: update readme\n 1 file changed, 4 insertions(+), 1 deletion(-)', explanation: 'main 后面是新提交的短哈希；第二行汇总这次快照包含的文件和行数变化。' },
      { command: 'git push', output: 'To github.com:example/practice.git\n   14b8a20..7ac21f3  main -> main', explanation: '本地 main 的新提交已经发送到远端 main；两个哈希表示远端分支更新前后的范围。' }
    ] }
  },
  B01: {
    title: '用 git status 读懂仓库',
    principle: '先判断文件处于哪一层，再决定下一条命令；不要在不了解状态时直接批量暂存。',
    sections: [
      { title: '三种核心状态', paragraphs: ['未跟踪表示 Git 还没有记录该文件；已修改未暂存表示工作区不同于暂存区；已暂存表示修改已经进入下一次提交候选。'] },
      { title: '常用用法', commands: [
        { command: 'git status', description: '带提示地显示完整状态，适合初学者。' },
        { command: 'git status --short', description: '用两列状态码紧凑显示，适合快速检查。' }
      ] }
    ],
    example: { context: '你修改了 lesson.md，并已将 notes.md 加入暂存区。', steps: [
      { command: 'git status --short', output: ' M lesson.md\nM  notes.md', explanation: '第一列代表暂存区、第二列代表工作区。lesson.md 的 M 在第二列，notes.md 的 M 在第一列。' },
      { command: 'git diff lesson.md', output: '-Incomplete.\n+Completed learning objective.', explanation: '普通 diff 展示 lesson.md 尚未暂存的内容变化：减号是旧内容，加号是新内容。' },
      { command: 'git diff --staged notes.md', output: '-Incomplete.\n+Git records snapshots.', explanation: 'staged diff 展示 notes.md 已进入暂存区、将包含在下一次提交中的变化。' }
    ] }
  },
  B02: {
    title: 'git add：精确选择下一次提交',
    principle: 'git add 不是“保存文件”，而是把当前文件内容复制到暂存区，形成下一次提交的候选快照。',
    sections: [
      { title: '用法与参数', commands: [
        { command: 'git add <文件或目录>', description: '暂存指定路径，最适合职责明确的小提交。' },
        { command: 'git add -p', description: '逐块选择同一文件中的部分修改，适合拆分混合改动。' },
        { command: 'git add -A', description: '暂存整个仓库的新增、修改和删除；使用前必须复核。' },
        { command: 'git add -u', description: '暂存已跟踪文件的修改和删除，不包含新文件。' },
        { command: 'git add .', description: '暂存当前目录及子目录的变化，容易混入无关文件。' }
      ] },
      { title: '适用场景', paragraphs: ['只提交任务相关文件时，明确写出路径；一个文件包含两类修改时使用 -p；批量参数只适合你已经完整检查过所有变化的情况。'] }
    ],
    example: { context: 'lesson.md 和 notes.md 是本次课程内容，scratch.txt 只是临时记录。', steps: [
      { command: 'git add lesson.md notes.md', output: '(无输出)', explanation: '成功时通常没有输出。只有明确列出的两个文件进入暂存区，scratch.txt 没有被选择。' },
      { command: 'git status', output: 'Changes to be committed:\n  modified: lesson.md\n  modified: notes.md\n\nUntracked files:\n  scratch.txt', explanation: '待提交区域只包含 lesson.md 和 notes.md；scratch.txt 单独列在未跟踪区域，不会进入提交。' },
      { command: 'git commit -m "docs: complete first lesson"', output: '[main 42e91bd] docs: complete first lesson\n 2 files changed, 2 insertions(+), 2 deletions(-)', explanation: 'Git 创建了一个新提交，提交信息正确，并确认其中只有两个文件发生变化。' },
      { command: 'git status --short', output: '?? scratch.txt', explanation: '两个问号表示 scratch.txt 仍是未跟踪文件，它没有进入刚才的提交。' }
    ] }
  },
  B03: {
    title: '用 diff 检查两类修改',
    principle: '普通 diff 和 staged diff 比较的不是同一组快照；两者结合才能回答“改了什么”和“将提交什么”。',
    sections: [
      { title: '常用用法', commands: [
        { command: 'git diff', description: '比较工作区与暂存区，显示尚未暂存的修改。' },
        { command: 'git diff --staged', description: '比较暂存区与 HEAD，显示下一次提交的内容。' },
        { command: 'git diff -- <路径>', description: '只检查指定文件或目录。' },
        { command: 'git diff --word-diff', description: '按词显示变化，适合文字内容。' }
      ] }
    ],
    example: { context: '你先暂存了 staged.md，随后又修改 working.md。', steps: [
      { command: 'git diff --name-only', output: 'working.md', explanation: '普通 diff 只列出工作区相对暂存区的变化，因此这里只看到尚未暂存的 working.md。' },
      { command: 'git diff --staged --name-only', output: 'staged.md', explanation: 'staged diff 只列出暂存区相对 HEAD 的变化，因此 staged.md 会进入下一次提交。' },
      { command: 'git status --short', output: 'M  staged.md\n M working.md', explanation: '两列 M 再次确认 staged.md 已暂存，而 working.md 仍只在工作区。' }
    ] }
  },
  B04: {
    title: '让每次提交只表达一个意图',
    principle: '干净提交的判断标准不是文件数量，而是能否用一句话准确描述它，并能独立审查或撤销。',
    sections: [
      { title: '拆分方法', paragraphs: ['先阅读所有 diff，按“文档、功能、测试、修复”等职责分组；每组分别 add、复核 staged diff、commit，最后查看日志。'] },
      { title: '常用命令', commands: [
        { command: 'git add <同一职责的文件>', description: '只选择当前提交所需内容。' },
        { command: 'git diff --staged', description: '确认提交边界准确。' },
        { command: 'git log --oneline -2', description: '复核最近两次提交的顺序与说明。' }
      ] }
    ],
    example: { context: 'guide.md 是文档修改，app.txt 与 app.test.txt 是同一个功能。', steps: [
      { command: 'git add guide.md && git commit -m "docs: improve learning guide"', output: '[main 219af04] docs: improve learning guide\n 1 file changed, 1 insertion(+), 1 deletion(-)', explanation: '第一份提交只包含 guide.md，提交标题准确说明它是文档改进。' },
      { command: 'git add app.txt app.test.txt && git commit -m "feat: add greeting"', output: '[main b731c8a] feat: add greeting\n 2 files changed, 2 insertions(+), 2 deletions(-)', explanation: '第二份提交把功能实现和对应测试放在一起，不混入文档修改。' },
      { command: 'git log --oneline -2', output: 'b731c8a feat: add greeting\n219af04 docs: improve learning guide', explanation: '日志按新到旧显示两次独立提交，历史能够直接表达修改结构。' }
    ] }
  },
  BC01: {
    title: '本地提交阶段复盘',
    principle: '完整流程是：盘点状态、阅读差异、排除临时文件、按职责暂存、提交并复核历史。',
    sections: [
      { title: '独立操作清单', commands: [
        { command: 'git status', description: '确认所有变化和未跟踪文件。' },
        { command: 'git diff / git diff --staged', description: '分别检查工作区和暂存区。' },
        { command: 'git log --oneline', description: '确认历史清晰且顺序正确。' }
      ] },
      { title: '风险判断', paragraphs: ['日志、密钥、构建产物和个人临时记录通常不应提交。发现干扰文件时，应保留未跟踪或加入合理的忽略规则，而不是顺手提交。'] }
    ],
    example: { context: 'profile.txt 与测试属于功能，profile.md 属于文档，scratch.log 是调试输出。', steps: [
      { command: 'git status --short', output: ' M profile.md\n M profile.test.txt\n M profile.txt\n?? scratch.log', explanation: '三份课程文件已修改；scratch.log 的两个问号说明它是未跟踪的临时文件。' },
      { command: 'git add profile.txt profile.test.txt && git commit -m "feat: complete profile formatter"', output: '[main a10c5e2] feat: complete profile formatter\n 2 files changed, 2 insertions(+), 2 deletions(-)', explanation: '功能实现和测试形成第一份提交，scratch.log 与文档都没有混入。' },
      { command: 'git add profile.md && git commit -m "docs: document profile formatter"', output: '[main d82f011] docs: document profile formatter\n 1 file changed, 1 insertion(+), 1 deletion(-)', explanation: '文档单独形成第二份提交，便于独立审查。' },
      { command: 'git status --short', output: '?? scratch.log', explanation: '最终只剩临时日志未跟踪，说明两份目标提交完成且没有污染历史。' }
    ] }
  },
  BR01: {
    title: '分支引用与安全创建',
    principle: '分支是指向提交的可移动引用；创建新分支时只是新增引用，不会复制文件、创建提交或移动原分支。',
    sections: [
      { title: '两种等价用法', commands: [
        { command: 'git switch -c <分支名>', description: '创建并切换，适合已经确定名称的新任务。' },
        { command: 'git branch <分支名>', description: '只创建引用，不改变当前分支。' },
        { command: 'git switch <分支名>', description: '切换到已有分支；不会创建不存在的分支。' },
        { command: 'git branch', description: '列出本地分支，星号表示当前分支。' }
      ] },
      { title: '参数差异', paragraphs: ['-c 是 switch 的 create 参数；不带 -c 时只能切换到已有分支。本课程不使用 switch -C、branch -D 或 --force，因为它们会重置或删除引用。'] },
      { title: '适用与不适用场景', paragraphs: ['开始独立功能、修复或实验时创建任务分支；只想查看历史时不需要新建分支。工作区存在不相关修改时，应先确认切换是否安全，不要用丢弃修改的参数强行切换。'] },
      { title: '最终仓库状态', paragraphs: ['feature/profile-card 与 main 指向同一课程检查点，当前分支是 feature/profile-card，工作区干净。这个状态把“创建引用”和“产生新提交”清楚地区分开。'] }
    ],
    example: { context: 'main 处于干净状态，你准备独立开发 profile card。示例哈希会因仓库而异。', steps: [
      { command: 'git branch', output: '* main', explanation: '星号表示当前在 main；此时还没有任务分支。' },
      { command: 'git switch -c feature/profile-card', output: "Switched to a new branch 'feature/profile-card'", explanation: 'Git 新建引用并把 HEAD 切换过去；命令没有创建提交。' },
      { command: 'git branch', output: '* feature/profile-card\n  main', explanation: '当前分支变为 feature/profile-card，main 仍然存在。' },
      { command: 'git log --oneline --decorate -1', output: '82c4e10 (HEAD -> feature/profile-card, main) chore: prepare BR01 baseline', explanation: '两个分支标签出现在同一提交旁，证明它们仍指向同一个对象；短哈希不是固定值。' }
    ] }
  },
  BR02: {
    title: '在任务分支形成独立历史',
    principle: '提交只会移动当前分支；在 feature/profile-card 提交后，main 仍停留在原提交，直到以后显式合并。',
    sections: [
      { title: '提交与观察命令', commands: [
        { command: 'git status', description: '确认当前分支及工作区状态。' },
        { command: 'git add <精确路径>', description: '只把当前任务文件放入暂存区。' },
        { command: 'git commit -m <标题>', description: '创建提交并移动当前分支引用。' },
        { command: 'git log --oneline --decorate', description: '同时观察提交顺序和分支标签位置。' }
      ] },
      { title: '参数与边界', paragraphs: ['--oneline 压缩每个提交为一行，--decorate 显示分支标签。它们只改变日志显示，不修改仓库。提交前仍需用 diff 与 status 检查精确内容。'] },
      { title: '适用与不适用场景', paragraphs: ['独立功能应在任务分支提交，便于审查和合并；不要把互不相关的修改塞进同一提交，也不要误以为切回 main 后任务提交会自动出现。'] },
      { title: '最终仓库状态', paragraphs: ['feature/profile-card 比 main 领先课程提交和一份功能提交；最新提交标题为 feat: add profile card，只包含实现与测试，工作区干净。这个例子直接证明提交只会移动当前分支。'] }
    ],
    example: { context: '你已在 feature/profile-card，profile-card.txt 与测试都完成，main 必须保持不变。', steps: [
      { command: 'git status --short --branch', output: '## feature/profile-card\n M profile-card.test.txt\n M profile-card.txt', explanation: '首行确认当前分支；第二列 M 表示两份文件只有工作区修改。' },
      { command: 'git add profile-card.txt profile-card.test.txt', output: '(无输出)', explanation: '成功时通常没有输出；两份精确路径已进入暂存区。' },
      { command: 'git commit -m "feat: add profile card"', output: '[feature/profile-card 9ab2f31] feat: add profile card\n 2 files changed, 2 insertions(+), 2 deletions(-)', explanation: '新提交位于任务分支，包含两份目标文件；短哈希会因环境而异。' },
      { command: 'git log --oneline --decorate -3', output: '9ab2f31 (HEAD -> feature/profile-card) feat: add profile card\n4c8d120 chore: prepare BR02 baseline\n82c4e10 (main) chore: prepare BR01 baseline', explanation: '任务分支标签位于最新提交，main 标签仍在更早提交，证明 main 没有自动移动。' },
      { command: 'git status --short', output: '(无输出)', explanation: 'status --short 无输出表示暂存区与工作区都干净。' }
    ] }
  },
  BR03: {
    title: '用快进合并移动主线引用',
    principle: '快进合并不会创建新提交；当 main 是任务分支的祖先时，它只把 main 引用移动到已有任务提交。',
    sections: [
      { title: '核心命令', commands: [
        { command: 'git switch main', description: '切换到接收变更的分支。' },
        { command: 'git merge --ff-only feature/profile-card', description: '只允许快进，无法快进时明确失败。' },
        { command: 'git log --oneline --decorate --graph', description: '用提交图和标签验证结果。' }
      ] },
      { title: '适用边界', paragraphs: ['--ff-only 适合要求线性历史且 main 没有分叉的场景；若双方都产生了新提交，应先理解分叉原因，不能强行移动引用。'] },
      { title: '最终证据', paragraphs: ['main 与 feature/profile-card 指向同一个既有提交，提交数量没有增加，工作区干净。'] }
    ],
    example: { context: 'main 落后任务分支一个提交，并且仍是它的祖先。', steps: [
      { command: 'git log --oneline --decorate --graph', output: '* 9ab2f31 (feature/profile-card) feat: add profile card\n* 82c4e10 (HEAD -> main) baseline', explanation: '历史没有分叉，因此满足快进前提。' },
      { command: 'git merge --ff-only feature/profile-card', output: 'Updating 82c4e10..9ab2f31\nFast-forward', explanation: 'Git 只移动 main，没有创建合并提交。' },
      { command: 'git log --oneline --decorate -1', output: '9ab2f31 (HEAD -> main, feature/profile-card) feat: add profile card', explanation: '两个分支标签落在同一对象上。' }
    ] }
  },
  BR04: {
    title: '读取并解决真实合并冲突',
    principle: '冲突是 Git 请求人工选择最终内容；正确解决需要保留双方意图、删除标记并创建具有两个父提交的合并提交。',
    sections: [
      { title: '解决流程', commands: [
        { command: 'git merge feature/release-note', description: '开始合并并暴露内容冲突。' },
        { command: 'git status', description: '识别未合并路径。' },
        { command: 'git add release-note.md', description: '确认编辑后的最终内容已解决冲突。' },
        { command: 'git commit -m "merge: reconcile release note"', description: '保存双父合并提交。' }
      ] },
      { title: '判断原则', paragraphs: ['不要机械选择 ours 或 theirs；先理解两边分别要保留的语义。本课最终内容必须同时包含 learners 与 maintainers。'] },
      { title: '最终证据', paragraphs: ['release-note.md 没有冲突标记，工作区干净，合并提交的两个父提交按 main、feature/release-note 排列。'] }
    ],
    example: { context: '两个分支都修改了发布说明中的受众。', steps: [
      { command: 'git merge feature/release-note', output: 'CONFLICT (content): Merge conflict in release-note.md', explanation: '非零退出码描述预期的 Git 状态，不是命令策略错误。' },
      { command: 'git add release-note.md', output: '(无输出)', explanation: '文件已编辑为 learners and maintainers，并删除所有冲突标记。' },
      { command: 'git commit -m "merge: reconcile release note"', output: '[main c31ab20] merge: reconcile release note', explanation: '提交保存人工决策并连接两条历史。' }
    ] }
  },
  BRC01: {
    title: '分支阶段综合挑战',
    principle: '把分支阶段的能力串成一条可验证历史：精确提交、真实冲突解决、双父合并以及最终快进。',
    sections: [
      { title: '完整路径', commands: [
        { command: 'git switch -c feature/project-summary', description: '建立任务分支。' },
        { command: 'git merge challenge/main-update', description: '合并辅助历史并解决 project.md 冲突。' },
        { command: 'git merge --ff-only feature/project-summary', description: '在 main 上接收已经完成的线性任务历史。' }
      ] },
      { title: '验收重点', paragraphs: ['挑战不靠选择题通过。系统会验证四个提交的父子关系、每个提交的精确文件集、最终文件内容、分支位置和干净工作区。'] },
      { title: '安全边界', paragraphs: ['重试只恢复课程声明的文件和 feature/project-summary；遇到个人分支、外部路径或不明提交时停止。'] }
    ],
    example: { context: '功能与文档先分开提交，随后吸收辅助分支的文档审批。', steps: [
      { command: 'git commit -m "feat: complete project summary"', output: '[feature/project-summary a10c5e2] feat: complete project summary\n 2 files changed', explanation: '实现与测试形成单一职责提交。' },
      { command: 'git add project.md', output: '(无输出)', explanation: '只暂存学习者完成的项目文档。' },
      { command: 'git commit -m "docs: document project summary"', output: '[feature/project-summary b41d730] docs: document project summary\n 1 file changed', explanation: '先保存文档提交，避免未提交修改阻止随后的合并。' },
      { command: 'git merge challenge/main-update', output: 'CONFLICT (content): Merge conflict in project.md', explanation: '任务文档与辅助审批修改同一处，需要组合语义。' },
      { command: 'git commit -m "merge: reconcile project summary"', output: '[feature/project-summary d82f011] merge: reconcile project summary', explanation: '最终文档为 ready and approved，提交连接两条历史。' },
      { command: 'git merge --ff-only feature/project-summary', output: 'Fast-forward', explanation: 'main 移动到完成的任务历史，不新增提交。' }
    ] }
  },
  R01: {
    title: '远端、跟踪引用与 upstream',
    principle: '远端、远端跟踪引用和本地分支是三个不同对象：origin 保存地址，origin/main 保存上次获取的位置，main 保存本地工作。',
    sections: [
      { title: '只读观察命令', commands: [
        { command: 'git remote -v', description: '列出远端短名称及 fetch、push 地址。' },
        { command: 'git branch -vv', description: '显示本地分支、upstream 和领先/落后关系。' },
        { command: 'git log --oneline --decorate', description: '把分支与远端跟踪标签放到提交图上观察。' }
      ] },
      { title: '关键边界', paragraphs: ['origin/main 不是对服务器的实时查询，也不是通常直接提交的分支；只有 fetch 等网络操作后，它才代表最近获取的远端位置。'] },
      { title: '最终状态', paragraphs: ['课程使用本地 bare 仓库模拟 origin。main、origin/main 与远端 main 指向同一提交，main 的 upstream 是 origin/main。'] }
    ],
    example: { context: '本地 main 已连接课程 origin，先只观察引用关系。', steps: [
      { command: 'git remote -v', output: 'origin  .../origin.git (fetch)\norigin  .../origin.git (push)', explanation: 'origin 是地址的短名称；两行分别表示获取和发布地址。' },
      { command: 'git branch -vv', output: '* main 31ad920 [origin/main] merge: reconcile project summary', explanation: '星号表示当前本地 main；方括号表示其 upstream 是 origin/main。' },
      { command: 'git log --oneline --decorate -3', output: '31ad920 (HEAD -> main, origin/main) merge: reconcile project summary', explanation: '两个本地引用当前位于同一对象；远端仓库仍是独立存储。' }
    ] }
  },
  R02: {
    title: '先 fetch，再决定是否整合',
    principle: 'fetch 获取信息但不整合本地工作：它下载远端对象并更新 origin/main，不移动 main，也不改工作区。',
    sections: [
      { title: '安全获取流程', commands: [
        { command: 'git fetch origin', description: '从 origin 下载新对象并更新远端跟踪引用。' },
        { command: 'git branch -vv', description: '查看 main 相对 upstream 的领先或落后状态。' },
        { command: 'git log --oneline --decorate main..origin/main', description: '只看远端已有而本地尚未包含的提交。' }
      ] },
      { title: '参数与适用场景', paragraphs: ['显式写 origin 可以限定获取来源。需要先审查远端变化、暂时不想合并，或排查非快进问题时，fetch 比直接 pull 更可控。'] },
      { title: '最终状态', paragraphs: ['origin/main 指向远端的新文档提交；main 与 HEAD 保持原位，工作区干净。这个差距正是后续整合课程的输入。'] }
    ],
    example: { context: '协作者已经发布 remote-update.md，本地 main 尚未包含它。', steps: [
      { command: 'git fetch origin', output: '31ad920..75be021  main -> origin/main', explanation: '右侧说明 origin/main 前移；没有显示本地 main 被更新。' },
      { command: 'git branch -vv', output: '* main 31ad920 [origin/main: behind 1] merge: reconcile project summary', explanation: 'main 仍在原提交，相对 upstream 落后一个提交。' },
      { command: 'git log --oneline --decorate main..origin/main', output: '75be021 (origin/main) docs: publish remote update', explanation: '范围表达式只列出 origin/main 可达但 main 不可达的提交。' },
      { command: 'git status', output: 'nothing to commit, working tree clean', explanation: 'fetch 没有修改工作区或暂存区。' }
    ] }
  },
  R03: {
    title: '用 fast-forward 整合远端更新',
    principle: 'fast-forward 只移动本地分支引用；`pull --ff-only` 在无法快进时拒绝操作，不会偷偷创建合并提交。',
    sections: [
      { title: '整合命令', commands: [
        { command: 'git branch -vv', description: '查看 main 相对 upstream 的落后状态。' },
        { command: 'git pull --ff-only', description: '获取后仅允许快进整合。' },
        { command: 'git log --oneline --decorate -3', description: '验证 main 与 origin/main 标签位置。' }
      ] },
      { title: '安全边界', paragraphs: ['--ff-only 适合远端历史是本地 main 直接后继的情况。出现分叉时先停止并比较，不用强制参数掩盖历史差异。'] },
      { title: '最终状态', paragraphs: ['main、origin/main 与 bare main 指向同一远端文档提交，工作区干净，没有新增合并提交。'] }
    ],
    example: { context: 'main 落后 origin/main 一个已经检查过的提交。', steps: [
      { command: 'git branch -vv', output: '* main 31ad920 [origin/main: behind 1] baseline', explanation: '本地 main 尚未包含远端提交。' },
      { command: 'git pull --ff-only', output: 'Updating 31ad920..75be021\nFast-forward', explanation: 'main 直接前移，没有创建合并提交。' },
      { command: 'git log --oneline --decorate -3', output: '75be021 (HEAD -> main, origin/main) docs: publish remote update', explanation: '两个本地引用现在位于同一提交。' }
    ] }
  },
  R04: {
    title: '安全发布本地提交',
    principle: 'push 把本地对象发送到远端并更新远端引用；普通 push 拒绝非快进覆盖，`-u` 额外设置 upstream。',
    sections: [
      { title: '发布命令', commands: [
        { command: 'git add collaboration-note.md', description: '精确暂存课程文件。' },
        { command: 'git commit -m "docs: publish collaboration note"', description: '创建单一职责提交。' },
        { command: 'git push -u origin main', description: '发布 main 并记录 upstream。' }
      ] },
      { title: '拒绝不是故障', paragraphs: ['non-fast-forward 表示远端含有本地尚未整合的历史。正确动作是 fetch、比较并安全整合，不是立即 force。'] },
      { title: '最终状态', paragraphs: ['本地 main、origin/main 与 bare main 同指发布提交；提交只包含 collaboration-note.md。'] }
    ],
    example: { context: '协作说明已在本地形成精确提交。', steps: [
      { command: 'git commit -m "docs: publish collaboration note"', output: '[main 91ce240] docs: publish collaboration note\n 1 file changed', explanation: '本地 main 前移，远端尚未改变。' },
      { command: 'git push -u origin main', output: '75be021..91ce240  main -> main\nbranch main set up to track origin/main', explanation: '远端 main 快进并确认 upstream。' },
      { command: 'git status', output: 'On branch main\nYour branch is up to date with origin/main.\nnothing to commit, working tree clean', explanation: '本地与 upstream 同步，而且工作区干净。' }
    ] }
  },
  RC01: {
    title: '远端协作综合挑战',
    principle: '把获取、比较、整合和发布串成可验证流程：本地提交必须建立在队友提交之后，不能覆盖远端历史。',
    sections: [
      { title: '完整流程', commands: [
        { command: 'git fetch origin', description: '获取队友提交并更新 origin/main。' },
        { command: 'git pull --ff-only', description: '把本地 main 快进到队友提交。' },
        { command: 'git push origin main', description: '发布包含双方工作的最终历史。' }
      ] },
      { title: '机器验收', paragraphs: ['挑战验证两个提交的父子顺序、精确文件和 blob，并要求本地 main、origin/main 与 bare main 同指最终提交。'] },
      { title: '最终状态', paragraphs: ['docs: publish team update 在前，feat: complete collaborative release 在后；工作区干净。'] }
    ],
    example: { context: '队友已发布文档，本地需要在其后发布实现与测试。', steps: [
      { command: 'git fetch origin', output: '91ce240..a12db30  main -> origin/main', explanation: '只更新远端跟踪引用。' },
      { command: 'git pull --ff-only', output: 'Updating 91ce240..a12db30\nFast-forward', explanation: '本地 main 安全纳入队友提交。' },
      { command: 'git commit -m "feat: complete collaborative release"', output: '[main c31ad52] feat: complete collaborative release\n 2 files changed', explanation: '本地提交以队友提交为父节点。' },
      { command: 'git push origin main', output: 'a12db30..c31ad52  main -> main', explanation: '远端最终包含双方按序提交。' }
    ] }
  },
  REC01: {
    title: '只放弃指定工作区修改',
    principle: '路径级 restore 只替换指定工作区文件；默认来源是 index，因此不会移动 HEAD，也不会触碰其他路径。',
    sections: [
      { title: '安全顺序', commands: [
        { command: 'git diff -- draft.md', description: '先确认即将放弃的具体差异。' },
        { command: 'git restore draft.md', description: '仅把 draft.md 恢复为 index 版本。' },
        { command: 'git status --short', description: '确认 keep.md 的修改仍然存在。' }
      ] },
      { title: '边界', paragraphs: ['restore 工作区内容是不可从 Git 自动找回的动作；路径必须精确，不能为了省事扩大到整个仓库。'] },
      { title: '最终状态', paragraphs: ['draft.md 干净，keep.md 仍为未暂存修改，HEAD 与 index 都没有移动。'] }
    ],
    example: { context: '两份文档都被编辑，但只确认 draft.md 的修改应丢弃。', steps: [
      { command: 'git status --short', output: ' M draft.md\n M keep.md', explanation: '两份文件都只有工作区修改。' },
      { command: 'git diff -- draft.md', output: '-draft=ready\n+draft=discard-this', explanation: '只审查目标路径，确认这段修改可以放弃。' },
      { command: 'git restore draft.md', output: '(无输出)', explanation: 'draft.md 被 index 版本替换，keep.md 不受影响。' },
      { command: 'git status --short', output: ' M keep.md', explanation: '只剩需要保留的个人修改。' }
    ] }
  },
  REC02: {
    title: '取消暂存但保留工作',
    principle: '取消暂存不等于丢弃修改：`--staged` 把 index 恢复为 HEAD，工作区文件仍保持编辑后的内容。',
    sections: [
      { title: '观察与操作', commands: [
        { command: 'git diff --staged -- stage-note.md', description: '查看当前会进入下一次提交的差异。' },
        { command: 'git restore --staged stage-note.md', description: '只重置该路径在 index 中的版本。' },
        { command: 'git diff -- stage-note.md', description: '证明修改已回到工作区而没有丢失。' }
      ] },
      { title: '边界', paragraphs: ['不要把 `git restore stage-note.md` 与带 `--staged` 的形式混淆：前者会丢弃工作区修改，后者只取消暂存。'] },
      { title: '最终状态', paragraphs: ['stage-note.md 与 keep-local.md 都是仅工作区修改；HEAD 不移动，文件内容保持精确。'] }
    ],
    example: { context: 'stage-note.md 被误暂存，但内容仍需要保留继续编辑。', steps: [
      { command: 'git diff --staged -- stage-note.md', output: '-stage=baseline\n+stage=keep-in-worktree', explanation: '差异当前位于 index。' },
      { command: 'git restore --staged stage-note.md', output: '(无输出)', explanation: 'index 回到 HEAD 版本，工作区内容没有改变。' },
      { command: 'git status --short', output: ' M keep-local.md\n M stage-note.md', explanation: '两份修改现在都只位于工作区。' }
    ] }
  },
  REC03: {
    title: '用 amend 修正尚未共享的最近提交',
    principle: 'amend 会创建一个新的提交对象来替换当前提交；父节点通常不变，但消息或快照变化会让提交 ID 改变。',
    sections: [
      { title: '补文件并修正标题', commands: [
        { command: 'git add amend-test.md', description: '先把遗漏文件加入 index。' },
        { command: 'git commit --amend -m "docs: complete recovery checklist"', description: '用完整快照与正确标题替换最近提交。' },
        { command: 'git log --oneline -2', description: '确认仍只有一个课程提交，并观察新 ID。' }
      ] },
      { title: '共享边界', paragraphs: ['已经推送且被他人基于其开发的提交不应随意 amend；替换 ID 会让双方历史分叉。'] },
      { title: '最终状态', paragraphs: ['检查点后恰好一个新提交，同时包含说明与测试文件，标题准确，工作区干净。'] }
    ],
    example: { context: '刚提交恢复清单后发现漏了验证文件，提交还没有推送。', steps: [
      { command: 'git add amend-test.md', output: '(无输出)', explanation: '遗漏文件进入 index，等待并入替换提交。' },
      { command: 'git commit --amend -m "docs: complete recovery checklist"', output: '[main 8f31c2a] docs: complete recovery checklist\n 2 files changed', explanation: 'Git 创建新提交并让 main 指向它；示例哈希会因环境而异。' },
      { command: 'git log --oneline -2', output: '8f31c2a docs: complete recovery checklist\n4b820ad chore: prepare REC02 baseline', explanation: '课程范围仍只有一个提交，而不是原提交后又追加修补提交。' }
    ] }
  },
  REC04: {
    title: '用 soft reset 撤回本地提交并保留暂存',
    principle: 'soft reset 移动分支但保留 index 和工作区，因此被撤回提交的差异仍完整位于暂存区。',
    sections: [
      { title: '安全操作', commands: [
        { command: 'git log --oneline -2', description: '确认目标是尚未共享的最近提交。' },
        { command: 'git reset --soft HEAD^', description: '把当前分支移动到父提交，不删除任何文件内容。' },
        { command: 'git diff --staged', description: '复核留下的完整暂存差异。' }
      ] },
      { title: '不要用于公共历史', paragraphs: ['reset 会改写分支历史。已经共享的提交应在后续 REC05 使用 revert 新增反向提交。'] },
      { title: '最终状态', paragraphs: ['main 指向原提交的父节点，两份新增文件仍在 index，工作区与 index 内容一致。'] }
    ],
    example: { context: '本地提交混合了两项工作，需要撤回后重新拆分，而且尚未推送。', steps: [
      { command: 'git log --oneline -2', output: 'c924a10 feat: add local recovery draft\n8f31c2a docs: complete recovery checklist', explanation: '先确认要撤回的是最顶部的本地提交；哈希只是示例。' },
      { command: 'git reset --soft HEAD^', output: '(无输出)', explanation: 'main 回到父提交；静默成功不代表内容消失。' },
      { command: 'git status --short', output: 'A  soft-reset-note.md\nA  soft-reset-test.md', explanation: '状态列第一位 A 表示两份文件完整保留在 index，可重新组织提交。' }
    ] }
  },
  REC05: {
    title: '用 revert 安全撤销共享提交',
    principle: 'revert 计算目标提交的反向补丁并新增提交，不删除、不移动原有公共历史，因此其他协作者已有的提交关系仍然成立。',
    sections: [
      { title: '共享边界', commands: [
        { command: 'git show --stat HEAD', description: '确认要反向处理的提交及其文件范围。' },
        { command: 'git revert --no-edit HEAD', description: '使用默认消息创建反向提交，避免改写共享历史。' },
        { command: 'git log --oneline -3', description: '确认原提交和 Revert 提交按顺序同时存在。' }
      ] },
      { title: '与 reset 的区别', paragraphs: ['reset 适合尚未共享的本地引用整理；revert 适合公共历史，因为它把“撤销”也记录成新的协作事实。'] },
      { title: '课程模拟', paragraphs: ['本课用本地 shared ref 模拟公共分支，避免写入真实 GitHub；Git 提交、反向补丁和对象关系都是真实的。'] },
      { title: '最终状态', paragraphs: ['shared ref 继续指向 risky banner 原提交，main 指向其 Revert 子提交，文件内容恢复安全值且工作区干净。'] }
    ],
    example: { context: '错误 banner 已经发布，团队需要在不重写公共历史的前提下立即关闭。', steps: [
      { command: 'git show --stat HEAD', output: 'commit 6a91fd2\n    feat: enable risky banner\n\n shared-banner.md | 2 +-', explanation: '示例哈希因环境而异；输出确认目标提交只影响 banner 文件。' },
      { command: 'git revert --no-edit HEAD', output: '[main b47c810] Revert "feat: enable risky banner"\n 1 file changed, 1 insertion(+), 1 deletion(-)', explanation: 'Git 新增反向提交；原提交 6a91fd2 没有被改写。' },
      { command: 'git log --oneline -3', output: 'b47c810 Revert "feat: enable risky banner"\n6a91fd2 feat: enable risky banner\n12ad804 chore: prepare REC05 baseline', explanation: '两次提交同时保留，历史明确表达了发布与撤销。' }
    ] }
  },
  RECC01: {
    title: '按事故边界选择恢复策略',
    principle: '先判断修改位于哪一层以及历史是否已经共享，再选择影响范围最小的命令；命令名字不是答案，提交边界才是。',
    sections: [
      { title: '四条独立分支', paragraphs: ['四个事故分别位于独立分支，因此 amend、revert 和 reset 不会争夺同一个 HEAD。main 始终保持不变。'] },
      { title: '策略映射', commands: [
        { command: 'git restore challenge-discard.md', description: '只放弃指定路径的工作区修改。' },
        { command: 'git commit --amend -m "docs: complete challenge summary"', description: '替换尚未共享且只需修正的最近提交。' },
        { command: 'git revert --no-edit HEAD', description: '为已经共享的错误提交追加反向提交。' },
        { command: 'git reset --soft HEAD^', description: '撤回尚未共享的本地提交，同时保留 index。' }
      ] },
      { title: '最终证据', paragraphs: ['restore 分支干净；amend 分支的父节点不变但旧 ID 被替换；revert 分支同时保留错误提交与反向提交；reset 分支停在父节点且两份文件仍已暂存。'] }
    ],
    example: { context: '一个练习仓库中同时出现四种恢复需求，课程把它们隔离到不同分支后逐项处理。', steps: [
      { command: 'git restore challenge-discard.md\ngit restore --staged challenge-stage.md\ngit restore challenge-stage.md', output: '(无输出)', explanation: 'restore 分支回到基线；工作区与 index 都不再携带事故修改。' },
      { command: 'git switch challenge/amend\ngit commit --amend -m "docs: complete challenge summary"', output: '[challenge/amend 91ac310] docs: complete challenge summary', explanation: '父节点和文件内容保持不变，提交消息变化产生新 ID。' },
      { command: 'git switch challenge/revert\ngit revert --no-edit HEAD', output: '[challenge/revert a2057be] Revert "feat: enable broken challenge feature"', explanation: '错误提交仍在历史中，反向提交成为它的新子节点。' },
      { command: 'git switch challenge/reset\ngit reset --soft HEAD^', output: '(无输出)\nA  challenge-reset-note.md\nA  challenge-reset-test.md', explanation: '分支回到父提交，两份新增内容仍完整位于 index。' }
    ] }
  },
  GH01: {
    title: '从 GitHub 仓库到本地 clone',
    principle: 'GitHub 的可见性是平台访问控制；Git 保存提交与引用。clone 会复制对象并建立本地 main、origin/main 和 upstream 关系。',
    sections: [
      { title: '创建时的三个决定', paragraphs: ['仓库可见性决定谁能通过平台访问；README 为首页提供项目说明；默认分支决定 clone 后检出的主线。本课用本地平台元数据模拟 private，不发起真实 GitHub 写操作。'] },
      { title: 'clone 后检查', commands: [
        { command: 'git remote -v', description: '查看 origin 指向哪个远端位置。' },
        { command: 'git branch -vv', description: '查看 main 的 upstream 与同步位置。' },
        { command: 'git show HEAD:README.md', description: '从提交对象读取 README 的精确内容。' }
      ] },
      { title: '边界', paragraphs: ['改变仓库 public/private 不会产生 Git commit，因为可见性属于 GitHub 的权限数据库；修改 README 才会形成可提交的文件差异。'] }
    ],
    example: { context: '团队刚创建 private 项目仓库并勾选 README，成员需要获得本地副本。', steps: [
      { command: 'git clone <repository-url> github-intro', output: "Cloning into 'github-intro'...\ndone.", explanation: '对象被复制到新目录；真实网络 clone 还会显示接收对象进度，具体 URL 和进度因环境而异。' },
      { command: 'git remote -v', output: 'origin  <repository-url> (fetch)\norigin  <repository-url> (push)', explanation: '同一个 origin 默认同时用于获取和发布；地址由实际仓库决定。' },
      { command: 'git branch -vv', output: '* main 42ac9de [origin/main] docs: initialize repository', explanation: '星号表示当前分支；方括号表示 main 的 upstream。示例哈希不是固定值。' },
      { command: 'git show HEAD:README.md', output: '# Learning Project\n\nPractice GitHub collaboration safely.', explanation: '输出来自 HEAD 提交中的 blob，证明 README 已进入版本历史。' }
    ] }
  },
  GH02: {
    title: '用 fork 与 upstream 分离发布权限和同步来源',
    principle: 'origin 指向自己的 fork，upstream 指向原始项目；fetch 只更新 upstream 的远端跟踪引用，不移动本地 main。',
    sections: [
      { title: '两个远端的职责', paragraphs: ['fork 是自己账号下的独立仓库副本，通常有发布权限，因此 clone 后的 origin 指向 fork。原始项目登记为 upstream，用来获取维护者的最新历史。'] },
      { title: 'fetch 的精确边界', commands: [
        { command: 'git remote -v', description: '核对 origin 与 upstream 的获取、发布地址，避免把贡献推错位置。' },
        { command: 'git fetch upstream', description: '下载 upstream 对象并更新 upstream/main，不自动合并或变基。' },
        { command: 'git log --oneline main..upstream/main', description: '比较后再决定怎样整合，不把“已获取”误认为“已合并”。' }
      ] },
      { title: '本课模拟结果', paragraphs: ['upstream/main 前移到只新增 CONTRIBUTING.md 的提交；本地 main、origin/main 和 fork 的 main 仍停在共同基线，工作区保持干净。'] }
    ],
    example: { context: '贡献者从自己的 fork 开始工作，并获取原项目刚发布的贡献指南。', steps: [
      { command: 'git clone <fork-url> github-fork', output: "Cloning into 'github-fork'...\ndone.", explanation: '本地 main 与 origin/main 指向 fork 的当前主线。' },
      { command: 'git remote add upstream <original-url>\ngit remote -v', output: 'origin    <fork-url> (fetch)\norigin    <fork-url> (push)\nupstream  <original-url> (fetch)\nupstream  <original-url> (push)', explanation: '两个远端名称明确表达发布目标与同步来源；示例 URL 会随仓库变化。' },
      { command: 'git fetch upstream', output: 'From <original-url>\n * [new branch] main -> upstream/main', explanation: 'Git 新建或更新 upstream/main；fetch 只更新 upstream 的远端跟踪引用。' },
      { command: 'git log --oneline --decorate main..upstream/main', output: '7ad31c2 (upstream/main) docs: add upstream contribution guide', explanation: '比较结果显示 upstream 多一个提交，而 main 保持不变；示例哈希不是固定值。' }
    ] }
  },
  GH03: {
    title: '把 Issue 变成可追踪的开发提交',
    principle: 'Issue 把需求、讨论和验收条件放在同一个工作单元中；引用 #3 会建立关联，但不会单独关闭 open Issue。',
    sections: [
      { title: '先确认问题边界', paragraphs: ['好的 Issue 说明预期结果与验收条件。开始编码前先确认编号、状态、基线和交付物，避免提交完成后才发现解决了错误问题。'] },
      { title: '分支与提交的追踪线索', commands: [
        { command: 'git switch --no-track -c issue/3-fork-sync upstream/main', description: '从原项目最新事实创建隔离分支，不把它设为跟踪无发布权限的 upstream。' },
        { command: 'git diff -- fork-sync.md', description: '把文件内容逐条对应到 Issue 验收条件。' },
        { command: 'git commit -m "docs: add fork sync guide (#3)"', description: '用编号建立提交到 Issue 的可追踪关联。' }
      ] },
      { title: '平台模拟边界', paragraphs: ['本课精确模拟 open Issue 元数据和提交引用产生的关联效果，不发起 GitHub 写操作。仅写 (#3) 不属于关闭关键字，因此 Issue 仍 open；后续 PR 合并阶段再处理关闭结果。'] }
    ],
    example: { context: '贡献者领取 Issue #3，在原项目最新提交之上完成 fork 同步指南。', steps: [
      { command: 'git switch --no-track -c issue/3-fork-sync upstream/main', output: "Switched to a new branch 'issue/3-fork-sync'", explanation: '新分支从 upstream/main 创建；--no-track 避免它默认向原项目发布。' },
      { command: 'git diff -- fork-sync.md', output: '+1. Run `git fetch upstream`.\n+2. Keep `main` unchanged...\n+3. Push contribution branches to `origin`.', explanation: '三行职责分别对应 Issue 的三个验收条件。' },
      { command: 'git add fork-sync.md\ngit commit -m "docs: add fork sync guide (#3)"', output: '[issue/3-fork-sync 84bd210] docs: add fork sync guide (#3)\n 1 file changed, 5 insertions(+)', explanation: '真实提交产生；GitHub 收到该提交后可在 #3 时间线显示关联，示例哈希不固定。' },
      { command: 'git log --oneline --decorate -2', output: '84bd210 (HEAD -> issue/3-fork-sync) docs: add fork sync guide (#3)\n7ad31c2 (upstream/main) docs: add upstream contribution guide', explanation: '任务提交直接位于上游基线之上，本地 main 和 fork main 未移动。' }
    ] }
  },
  GH04: {
    title: '用明确 base/head 创建可审查的 Pull Request',
    principle: 'PR 是平台上的合入请求；创建 PR 不会立即移动 base 分支或关闭 Issue，只有后续合并才产生这些结果。',
    sections: [
      { title: '先发布 head', paragraphs: ['GitHub 只能为平台可见的分支创建 PR。本课先把任务分支推送到自己的 fork，避免尝试向没有权限的 upstream 直接写入。'] },
      { title: 'PR 的四个关键事实', commands: [
        { command: 'git push -u origin issue/3-fork-sync', description: '发布 head，并建立本地到 fork 分支的跟踪关系。' },
        { command: 'git branch -vv', description: '确认 head 分支跟踪 origin，而 main 仍跟踪 origin/main。' },
        { command: 'git log --oneline upstream/main..HEAD', description: '提交 PR 前复核审查者实际会看到的提交集合。' }
      ] },
      { title: '描述与关闭条件', paragraphs: ['标题概括单一结果；Summary 解释为什么和改了什么；Validation 记录怎样确认；Closes #3 声明合并进入默认分支后关闭 Issue #3。创建时 Issue 仍 open。'] }
    ],
    example: { context: '贡献者发布 fork 同步指南，并向原项目 main 创建 PR。', steps: [
      { command: 'git push -u origin issue/3-fork-sync', output: ' * [new branch] issue/3-fork-sync -> issue/3-fork-sync\nbranch set up to track origin/issue/3-fork-sync.', explanation: 'fork 获得任务分支，本地 upstream 设置为 origin 同名分支。' },
      { command: 'Base: upstream:main\nHead: fork:issue/3-fork-sync', output: '1 commit · 1 file changed', explanation: '平台比较 base 与 head，审查范围只有任务提交和 fork-sync.md。' },
      { command: 'Title: docs: add fork sync guide\nBody: Summary + Validation + Closes #3', output: 'Pull request #4 opened', explanation: '本地模拟平台创建 open PR；真实 GitHub 会生成讨论、检查和 review 页面。' },
      { command: 'Check base and Issue state', output: 'upstream/main unchanged\nIssue #3 open', explanation: '创建只是请求，尚未合并，因此 base 与 Issue 状态不变。' }
    ] }
  },
  GH05: {
    title: '在同一个 PR head 上回应 Review 并合并',
    principle: '修复应追加到同一个 head 分支；push 会让已有 PR 自动纳入新提交，而合并才会移动 base 并触发关闭关键字。',
    sections: [
      { title: '读懂 review 状态', paragraphs: ['changes_requested 表示当前 head 尚未获准合并。先理解具体路径与意见，再用一个职责单一的提交修正；不要删除原讨论或另开无关 PR 来逃避反馈。'] },
      { title: '更新同一个 head', commands: [
        { command: 'git diff -- fork-sync.md', description: '确认准备好的修改只回应维护者指出的发布目标问题。' },
        { command: 'git commit -m "docs: clarify fork sync destination"', description: '把修正追加到原 PR head 之后，保留审查历史。' },
        { command: 'git push origin issue/3-fork-sync', description: '更新 fork 上的同名 head；已有 PR 自动展示新提交。' }
      ] },
      { title: '模拟与真实结果', paragraphs: ['本课真实创建修复提交、push 和双父 merge commit；平台回复、resolve、PR merged 与 Issue closed 用精确本地元数据模拟。合并后远端 upstream main 已移动，但本地 upstream/main 要等下一次 fetch 才更新。'] }
    ],
    example: { context: '维护者要求明确贡献分支应推到 origin，而不是直接推到 upstream。', steps: [
      { command: 'git diff -- fork-sync.md', output: '+4. Push the task branch to `origin`, then propose it to `upstream` through a pull request.', explanation: '修改直接回答 review，且没有扩张到其他文件。' },
      { command: 'git add fork-sync.md\ngit commit -m "docs: clarify fork sync destination"', output: '[issue/3-fork-sync b35d910] docs: clarify fork sync destination\n 1 file changed, 1 insertion(+)', explanation: '修复成为原 head 的子提交；示例哈希会随仓库变化。' },
      { command: 'git push origin issue/3-fork-sync', output: '84bd210..b35d910  issue/3-fork-sync -> issue/3-fork-sync', explanation: '同一个 PR head 前移，平台无需重新创建 PR。' },
      { command: 'Resolve review and merge PR #4', output: 'PR #4 merged\nIssue #3 closed\nupstream/main -> merge commit', explanation: '本地平台模拟回复与关闭状态；真实 merge commit 的两个父提交分别是原 base 与更新后的 head。' }
    ] }
  },
  GHC01: {
    title: '把 GitHub 协作组织成一条完整证据链',
    principle: '把需求、提交、审查与合并组织成同一条证据链；平台状态必须与精确的 Git head、base 和对象图一致。',
    sections: [
      { title: '从最新事实开始', commands: [
        { command: 'git fetch upstream', description: '获取前一门课程已经合入的 upstream/main；fetch 后再创建挑战分支。' },
        { command: 'git switch --no-track -c issue/8-release-checklist upstream/main', description: '让 Issue #8 的初始提交直接建立在最新上游基线上。' }
      ] },
      { title: '两轮 head 更新', paragraphs: ['初始提交关联 Issue 并发布到 fork；本地平台随后创建 PR #9 和 changes_requested。第二个提交只处理 rollback 反馈，并继续发布到同一个 head。'] },
      { title: '最终对象与平台结果', paragraphs: ['验收创建真实双父 merge commit：第一父提交是挑战开始时的 upstream/main，第二父提交是修复后的 PR head。平台元数据同时记录回复已解决、PR merged 和 Issue #8 closed。'] }
    ],
    example: { context: '贡献者独立完成 release checklist，从 Issue #8 一直推进到合并。', steps: [
      { command: 'git fetch upstream\ngit switch --no-track -c issue/8-release-checklist upstream/main', output: "Switched to a new branch 'issue/8-release-checklist'", explanation: '分支基线是已包含前一 PR 的最新 upstream/main。' },
      { command: 'git add release-checklist.md\ngit commit -m "docs: add release checklist (#8)"\ngit push -u origin issue/8-release-checklist', output: 'Pull request #9 opened\nReview: changes_requested', explanation: 'Git 操作真实执行；PR 与 review 由本地平台精确模拟。' },
      { command: 'git commit -m "docs: address release checklist review"\ngit push origin issue/8-release-checklist', output: 'issue/8-release-checklist -> issue/8-release-checklist', explanation: '已有 PR 自动纳入修复提交，讨论仍属于同一证据链。' },
      { command: 'Merge PR #9', output: 'PR #9 merged\nIssue #8 closed', explanation: '真实 merge commit 和模拟平台结果同时满足挑战验收。' }
    ] }
  }
};

export function ReviewLesson({ courseId }: { courseId: string }) {
  const review = reviews[courseId];
  if (!review) return <section className="review-article"><p>本课程的复习内容正在整理。</p></section>;
  return <article className="review-article">
    <header><p className="section-label">知识复习</p><h3>{review.title}</h3><p className="review-principle">{review.principle}</p></header>
    {review.sections.map((section) => <section key={section.title}>
      <h4>{section.title}</h4>
      {section.paragraphs?.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
      {section.commands ? <dl className="review-commands">{section.commands.map((item) => <div key={item.command}><dt><code>{item.command}</code></dt><dd>{item.description}</dd></div>)}</dl> : null}
    </section>)}
    <section className="review-example"><p className="section-label">真实例子</p><p>{review.example.context}</p>
      <div className="review-steps">{review.example.steps.map((step, index) => <section className="review-step" key={`${step.command}-${index}`}>
        <h5>步骤 {index + 1}</h5>
        <div className="review-step-grid">
          <div><p className="example-label">命令</p><pre><code>{step.command}</code></pre></div>
          <div><p className="example-label">命令输出</p><pre><code>{step.output}</code></pre></div>
        </div>
        <div className="output-explanation"><p className="example-label">输出解释</p><p>{step.explanation}</p></div>
      </section>)}</div>
    </section>
  </article>;
}
