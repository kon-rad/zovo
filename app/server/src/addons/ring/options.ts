export interface RingRouterOptions {
  /** A client pulls from the server; the server receives pushes and has no pull. */
  allowPull: boolean;
  /** ssh alias of the server. */
  host: string;
  db: string;
  /** Overridden in tests so no ssh happens. */
  fetchDump?: (host: string, db: string) => Promise<Record<'ring_raw' | 'ring_daily' | 'ring_samples' | 'ring_sleep_stages', unknown[]>>;
}
