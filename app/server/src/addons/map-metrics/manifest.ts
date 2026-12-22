import { defineFeature } from '../../features/types.js';

export default defineFeature({
  name: 'map-metrics',
  core: false,
  summary: 'Optional daily metrics and social post checkpoints for Brain Map',
  nav: [],
  cli: [
    { command: 'metrics', entry: 'cli-metrics.js', summary: 'write the daily metrics the map shows' },
  ],
  timers: [
    {
      unit: 'secondbrain-metrics',
      summary: 'write the daily metrics, daily',
      calendar: '*-*-* 00:30:00 UTC',
      command: 'metrics collect',
      description: "Second Brain: collect the brain map's numbers (followers, fund Safe) and social post stats",
      timerDescription: 'Brain map metrics, once a day',
      persistent: true,
      randomizedDelaySec: 300,
      service: {
        after: ['network-online.target', 'postgresql.service'],
        requires: ['postgresql.service'],
        directives: ['SuccessExitStatus=2', 'TimeoutStartSec=180'],
      },
    },
    {
      unit: 'secondbrain-metrics-checkpoints',
      summary: 'read social posts at 24 h, 72 h and 7 d, hourly',
      calendar: '*-*-* *:45:00',
      command: 'metrics checkpoints',
      description: 'Second Brain: per-post social readings at 24 h, 72 h and 7 days (social_post_metrics)',
      timerDescription: 'Social post checkpoints, hourly',
      persistent: true,
      randomizedDelaySec: 120,
      service: {
        after: ['network-online.target', 'postgresql.service'],
        requires: ['postgresql.service'],
        directives: ['SuccessExitStatus=2', 'TimeoutStartSec=180'],
      },
    },
  ],
  wrappers: [],
  // Both optional: the social metrics collectors (docs/social-metrics.md) report a missing key per account.
  env: ['YOUTUBE_API_KEY', 'SOCIAL_TOKEN_ENC_KEY'],
  docs: 'docs/modules.md#map',
});
