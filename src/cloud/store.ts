// What the cloud engine needs of a place to keep one document. The Puter one is the only real one; tests use a fake.

export type StoreErrorKind = 'offline' | 'signed-out' | 'allowance-spent' | 'refused' | 'damaged' | 'wrong-app';

export class StoreError extends Error {
  readonly kind: StoreErrorKind;
  constructor(kind: StoreErrorKind, message: string = kind) {
    super(message);
    this.name = 'StoreError';
    this.kind = kind;
  }
}

export interface Account {
  /** Stays the same however often the account is signed into. */
  id: string;
  name: string;
  /** Its data goes when the session does. */
  guest: boolean;
}

/**
 * Every call rejects with a `StoreError` and keeps to a time limit of its own: nothing here may wait for ever, open a
 * window or ask the player anything.
 */
export interface Store {
  who(): Promise<Account>;
  /** The document as written, or null when the account has none. "Could not read" is an error, never null. */
  read(): Promise<string | null>;
  write(doc: string): Promise<void>;
  /** The second copy: the document about to be replaced for good. */
  writeBefore(doc: string): Promise<void>;
  /** Removes the document and the second copy, of both profiles. */
  remove(): Promise<void>;
}
