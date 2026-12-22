import { defineFeature } from '../../features/types.js';

export default defineFeature({
  name: 'map',
  core: true,
  summary: 'Explore connections between notes, with optional projects, goals and metrics',
  nav: [{ section: 'Vault', label: 'Brain Map', path: '/map' }],
  cli: [
    { command: 'map-build', entry: 'cli-map.js', summary: 'build the brain map data' },
    { command: 'backlinks', entry: 'cli-backlinks.js', summary: 'write a "related" block at the end of notes from their links (dry run unless --write)' },
  ],
  timers: [
    {
      unit: 'secondbrain-map-build',
      summary: 'rebuild the brain map, hourly',
      calendar: '*-*-* *:20:00',
      command: 'map-build',
      description: 'Second Brain: rebuild the brain map layout (map_* tables) from the index and tracker',
      timerDescription: 'Brain Map layout, hourly (the server rescans every 30 minutes)',
      persistent: true,
      randomizedDelaySec: 60,
      service: { after: ['network-online.target', 'postgresql.service'], requires: ['postgresql.service'], directives: ['TimeoutStartSec=300'] },
    },
  ],
  wrappers: [],
  env: [],
  docs: 'docs/modules.md#map',
});
