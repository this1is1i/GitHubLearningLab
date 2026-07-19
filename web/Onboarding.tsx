export function Onboarding({ repository, onInitialize }: { repository: string; onInitialize(): void }) {
  return <main className="onboarding">
    <span className="eyebrow">首次设置</span>
    <h1>准备你的练习沙箱</h1>
    <p>Learning Lab 将只监听并管理下面这个空目录，不会扫描其他仓库。</p>
    <code>{repository}</code>
    <div className="warning">初始化会创建 main 分支、基线提交、origin 和内部恢复引用，但不会自动推送。</div>
    <button onClick={onInitialize}>初始化练习仓库</button>
  </main>;
}
