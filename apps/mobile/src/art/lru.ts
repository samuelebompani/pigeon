/** A tiny least-recently-used cache. */
export class Lru<T> {
  private readonly items = new Map<string, T>();

  constructor(private readonly max: number) {}

  get size(): number {
    return this.items.size;
  }

  get(key: string): T | undefined {
    const value = this.items.get(key);
    if (value !== undefined) {
      this.items.delete(key);
      this.items.set(key, value);
    }
    return value;
  }

  set(key: string, value: T): T {
    this.items.delete(key);
    this.items.set(key, value);
    if (this.items.size > this.max) this.items.delete(this.items.keys().next().value as string);
    return value;
  }

  delete(key: string): void {
    this.items.delete(key);
  }

  getOrCreate(key: string, create: () => T): T {
    return this.get(key) ?? this.set(key, create());
  }
}
