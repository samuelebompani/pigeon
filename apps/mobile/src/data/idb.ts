/** Settles when a transaction is really over. A full disk shows only here, after every request has succeeded. */
export function committed(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Not saved'));
  });
}
