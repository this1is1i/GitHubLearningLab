export class LearningEvents {
  #listeners = new Set<(event: unknown) => void>();
  publish(event: unknown): void { for (const listener of this.#listeners) listener(event); }
  subscribe(listener: (event: unknown) => void): () => void { this.#listeners.add(listener); return () => this.#listeners.delete(listener); }
}
