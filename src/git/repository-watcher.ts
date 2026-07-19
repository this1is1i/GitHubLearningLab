import chokidar, { type FSWatcher } from 'chokidar';
import { readRepositorySnapshot, type RepositorySnapshot } from './repository-snapshot.js';

export interface RepositoryChangedEvent { type: 'repository.snapshot.changed'; snapshot: RepositorySnapshot }

export class RepositoryWatcher {
  #watcher?: FSWatcher;
  #timer?: NodeJS.Timeout;
  constructor(private readonly repository: string, private readonly publish: (event: RepositoryChangedEvent) => void, private readonly log = console.log) {}
  async start(): Promise<void> {
    this.#watcher = chokidar.watch(this.repository, { ignoreInitial: true, ignored: /(^|[/\\])\.git[/\\]objects[/\\]/ });
    this.#watcher.on('all', () => {
      if (this.#timer) clearTimeout(this.#timer);
      this.#timer = setTimeout(() => {
        const snapshot = readRepositorySnapshot(this.repository);
        this.log(`[Learning Lab] 仓库状态已更新：${snapshot.files.length} 个文件变化`);
        this.publish({ type: 'repository.snapshot.changed', snapshot });
      }, 300);
    });
    await new Promise<void>((resolve) => this.#watcher!.once('ready', resolve));
  }
  async close(): Promise<void> { if (this.#timer) clearTimeout(this.#timer); await this.#watcher?.close(); }
}
