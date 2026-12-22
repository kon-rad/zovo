import { expect, it } from 'vitest';
import { pluginSelection } from '../src/routes/Plugins.js';

it('retains legacy tracker use when enabling a different plugin', () => {
  const { data, ids } = pluginSelection('{"addons":["voice"],"projects":{"reportFile":"report.md"}}');
  expect([...ids]).toEqual(['voice', 'projects']);
  expect(data.projects.reportFile).toBe('report.md');
});
it('honors explicit removal and leaves fresh workspaces minimal', () => {
  expect(pluginSelection('{"pluginFormat":1,"projects":{},"addons":[]}').ids.size).toBe(0);
  expect(pluginSelection('{}').ids.size).toBe(0);
  expect(() => pluginSelection('{"addons":"ring"}')).toThrow();
});
