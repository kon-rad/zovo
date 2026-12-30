import { defineFeature } from '../../features/types.js';
export default defineFeature({ name: 'observatory', core: false,
  summary: 'Replay authorized agent activity in the Company City scene with explicit source coverage',
  nav: [{ section: 'Work', label: 'Company City', path: '/observatory' }], cli: [], timers: [], wrappers: [], env: [], docs: 'docs/observatory.md',
  health: { label: 'the observatory evidence tables answer', tables: ['archive_messages', 'archive_sessions', 'usage_runs', 'usage_calls', 'card_events', 'org_messages'] },
});
