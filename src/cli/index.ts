#!/usr/bin/env node
import { Command } from 'commander';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import open from 'open';
import { ProgressStore } from '../persistence/progress-store.js';
import { buildServer } from '../server/server.js';
import { registerWebAssets } from '../server/web-assets.js';
import { diagnoseEnvironment, getStartupMode } from './doctor.js';
import { LearningEvents } from '../server/learning-events.js';
import { RepositoryWatcher } from '../git/repository-watcher.js';
import { courseIds } from '../course-content/catalog.js';

const defaultRepository = 'D:\\AAWorkSpeace\\liteplay\\GitHubPracticeOperation';
const program = new Command().name('github-learning-lab').description('在真实仓库中学习 Git 与 GitHub');

program.command('doctor').option('-r, --repository <path>', '练习仓库路径', defaultRepository)
  .action((options) => console.log(JSON.stringify(diagnoseEnvironment(resolve(options.repository)), null, 2)));

program.command('start').option('-r, --repository <path>', '练习仓库路径', defaultRepository)
  .option('-p, --port <number>', '本地端口', '4179').action(async (options) => {
    const repository = resolve(options.repository);
    const report = diagnoseEnvironment(repository);
    if (!report.git.available) throw new Error('未找到 Git，请先安装 Git for Windows。');
    if (getStartupMode(report) === 'blocked') throw new Error(`练习路径无法安全使用：${repository}`);

    const localAppData = process.env.LOCALAPPDATA ?? join(process.cwd(), '.learning-lab-data');
    const dataDirectory = join(localAppData, 'GitHubLearningLab');
    mkdirSync(join(dataDirectory, 'logs'), { recursive: true });
    mkdirSync(join(dataDirectory, 'snapshots'), { recursive: true });
    const store = new ProgressStore(join(dataDirectory, 'learning.db'));
    store.initializeCourses(courseIds);
    const events = new LearningEvents();
    const watcher = new RepositoryWatcher(repository, (event) => events.publish(event));
    if (report.repository.state === 'git') await watcher.start();
    const server = buildServer({
      store,
      practiceRepository: repository,
      events,
      onRepositoryInitialized: () => watcher.start()
    });
    const cliDirectory = dirname(fileURLToPath(import.meta.url));
    const webRoot = resolve(cliDirectory, '..', 'web');
    await registerWebAssets(server, webRoot);

    let address: string;
    try {
      address = await server.listen({ host: '127.0.0.1', port: Number(options.port) });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
      address = await server.listen({ host: '127.0.0.1', port: 0 });
    }
    console.log(`GitHub Learning Lab 正在监听 ${repository}`);
    console.log(`课程面板：${address}`);
    void open(address).catch(() => undefined);
    const shutdown = async () => { await watcher.close(); await server.close(); store.close(); process.exit(0); };
    process.once('SIGINT', () => void shutdown());
    process.once('SIGTERM', () => void shutdown());
  });

await program.parseAsync();
