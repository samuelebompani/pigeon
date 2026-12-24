import { useEffect, useId, useSyncExternalStore } from 'react';

/** How many pigeons may move at the same time. The others show their still picture. */
export const PIP_BUDGET = 2;

type Request = { id: string; priority: number; seq: number };

export class PipBudget {
  private requests: Request[] = [];
  private winners = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private seq = 0;

  constructor(private readonly limit = PIP_BUDGET) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  has(id: string): boolean {
    return this.winners.has(id);
  }

  request(id: string, priority: number): void {
    const known = this.requests.find((r) => r.id === id);
    if (known?.priority === priority) return;
    // A change of priority keeps the place in the queue, so pigeons do not swap by accident.
    this.requests = [...this.requests.filter((r) => r.id !== id), { id, priority, seq: known?.seq ?? (this.seq += 1) }];
    this.settle();
  }

  release(id: string): void {
    if (!this.requests.some((r) => r.id === id)) return;
    this.requests = this.requests.filter((r) => r.id !== id);
    this.settle();
  }

  private settle(): void {
    const next = [...this.requests].sort((a, b) => b.priority - a.priority || b.seq - a.seq).slice(0, this.limit).map((r) => r.id);
    if (next.length === this.winners.size && next.every((id) => this.winners.has(id))) return;
    this.winners = new Set(next);
    this.listeners.forEach((listener) => listener());
  }
}

const budget = new PipBudget();

/**
 * Asks for one of the two places for moving pigeons. Returns whether this component has it now.
 * Screens with their own moving pigeon (a game, for example) can use it too.
 */
export function usePipBudget(wants: boolean, priority = 0): boolean {
  const id = useId();
  useEffect(() => {
    if (!wants) return undefined;
    budget.request(id, priority);
    return undefined;
  }, [id, wants, priority]);
  useEffect(() => {
    if (!wants) return undefined;
    return () => budget.release(id);
  }, [id, wants]);
  const granted = useSyncExternalStore(budget.subscribe, () => budget.has(id), () => false);
  return wants && granted;
}
