import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { ReactNode } from 'react';
import { api } from '../lib/api.js';

export function useTrackerEnabled() {
  const meta = useQuery({ queryKey: ['meta'], queryFn: api.meta, staleTime: 60_000 });
  return meta.data?.modules?.includes('projects') ?? false;
}

/** Retain historic attribution even when the tracker is unavailable. */
export function TrackerReference({ children }: { children: ReactNode }) {
  return useTrackerEnabled()
    ? <Link to="/projects?view=board" className="text-xs text-[var(--accent)] hover:underline">{children}</Link>
    : <span className="text-xs text-[var(--ink-dim)]">{children}</span>;
}
