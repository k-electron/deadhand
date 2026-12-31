// The list of upgrade steps for stored progress. How to add one: docs/ARCHITECTURE.md, "Saves".

/**
 * A change that a new default in the readers of save.ts cannot make: something reset, paid back or said. Data only,
 * with every number written out here, so that the same save upgraded twice over, on two devices, comes out the same.
 */
export interface UpgradeStep {
  /** The save version this step brings progress to. It runs on progress stored under any lower one. */
  to: number;
  /**
   * What starts again. `run` closes the run in progress, paid as if walked away from but not counted as a loss. The
   * others empty the stakes, the daily board or the weekly board.
   */
  resets?: readonly ('run' | 'stakes' | 'daily' | 'weekly')[];
  /**
   * Perks sold back: what each level cost, frozen here, never read from PERKS. Each perk listed is taken away and its
   * price handed back; a perk not listed is kept.
   */
  refundPerks?: Readonly<Record<string, readonly number[]>>;
  /** Markers paid on top. */
  markers?: number;
  /** Shown once on the title. */
  message?: string;
}

/** In order of `to`. Never remove one: every old save passes through all of those above its version. */
export const STEPS: readonly UpgradeStep[] = [];
