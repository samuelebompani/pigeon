// Logout can be cut short: the person closes the app, the phone kills it. A mark written before the first key goes
// and taken away after the last record lets the next start finish the job, even when nobody is signed in.
import type { KeyVault, Locks, RecordStore } from './platform';

export type WipeDeps = {
  /** Must not be part of `vault` or `records`: it has to outlive both. */
  mark: KeyVault;
  vault: { clear(): Promise<void> };
  records: Pick<RecordStore, 'entries' | 'remove'>;
  locks: Locks;
};
const NAME = 'pigeon.secret.wipe';

export function createWipe({ mark, vault, records, locks }: WipeDeps) {
  const alone = <T>(task: () => Promise<T>) => locks.run('pigeon-secret-wipe', task);
  /** Keys first: once they are gone the records cannot be read. */
  const everything = async () => {
    await vault.clear();
    for (const [name] of await records.entries('secret.')) await records.remove(name);
  };
  return {
    /** Runs `destroy` (or removes everything). The mark stays if it fails. */
    run: (destroy: () => Promise<void> = everything): Promise<void> => alone(async () => {
      // Not being able to leave the mark is no reason to keep the letters.
      await mark.set(NAME, '1').catch(() => undefined);
      await destroy();
      await mark.remove(NAME);
    }),
    /** Finishes what an interrupted run() left. Must succeed before new keys are made, or they would go too. */
    finish: (): Promise<void> => alone(async () => {
      if ((await mark.get(NAME)) === null) return;
      await everything();
      await mark.remove(NAME);
    }),
  };
}
