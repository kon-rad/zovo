import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import SyncChip from '../src/components/SyncChip.js';

vi.mock('@tanstack/react-query', () => ({
  useQuery: () => ({ data: {
    installed: true, last_result: 'error', conflict_files: [],
    last_error: 'Unreadable files (1): notes/report.md. Check ownership and read permissions.',
  } }),
}));

it('offers the path and repair on touch and keyboard', () => {
  render(<SyncChip />);
  const button = screen.getByRole('button', { name: /unreadable/i });
  const detail = document.getElementById(button.getAttribute('popovertarget')!);
  expect(detail?.textContent).toContain('notes/report.md');
  expect(detail?.textContent).toContain('ownership');
});
