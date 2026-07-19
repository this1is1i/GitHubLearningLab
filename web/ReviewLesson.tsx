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
