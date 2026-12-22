import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { bootDesk, loadRouteModule } = vi.hoisted(() => ({ bootDesk: vi.fn(), loadRouteModule: vi.fn() }));
vi.mock('../src/addons/desk/boot.js', () => ({ bootDesk }));
vi.mock('../src/routes/map.js', async (load) => {
  loadRouteModule('map');
  return load();
});
vi.mock('../src/addons/uploads/routes.js', async (load) => {
  loadRouteModule('uploads');
  return load();
});
vi.mock('../src/addons/desk/routes.js', async (load) => {
  loadRouteModule('desk');
  return load();
});

describe('addon lifecycle', () => {
  it('loads the core map lazily and accepts the legacy add-on selection without a duplicate mount', async () => {
    const { createAppWithAddons } = await import('../src/app-factory.js');
    const { loadAddonFeatures } = await import('../src/addons/runtime.js');
    const { moduleSet } = await import('../src/modules.js');

    const core = moduleSet('');
    const fresh = createAppWithAddons(await loadAddonFeatures(core), { modules: core });
    expect(loadRouteModule).not.toHaveBeenCalled();
    await request(fresh).get('/api/map/graph?version=bad').expect(400);
    const freshMeta = await request(fresh).get('/api/meta').expect(200);
    expect(freshMeta.body.nav).toContainEqual(expect.objectContaining({ path: '/map' }));

    const modules = moduleSet('', ['map']);
    const enabled = createAppWithAddons(await loadAddonFeatures(modules), { modules });
    expect(loadRouteModule.mock.calls).toEqual([['map']]);
    await request(enabled).get('/api/map/graph?version=bad').expect(400);
    const enabledMeta = await request(enabled).get('/api/meta').expect(200);
    expect(enabledMeta.body.nav.filter((item: { path: string }) => item.path === '/map')).toHaveLength(1);
  });

  beforeEach(() => bootDesk.mockReset());

  it('keeps the same first-party factories for each add-on and the combined catalog', async () => {
    const { ADDON_FEATURES } = await import('../src/addons/index.js');
    const { loadAddonFeatures } = await import('../src/addons/runtime.js');
    const { ADDON_MODULES } = await import('../src/modules.js');

    for (const id of ADDON_MODULES) {
      await expect(loadAddonFeatures(new Set([id]))).resolves.toEqual(ADDON_FEATURES.filter(({ name }) => name === id));
    }
    await expect(loadAddonFeatures(new Set(ADDON_MODULES))).resolves.toEqual(ADDON_FEATURES);
  });

  it('does not load or boot the hiring desk when its module is disabled', async () => {
    const { bootAddons } = await import('../src/addons/runtime.js');
    const { config } = await import('../src/config.js');

    await expect(bootAddons(new Set(), config)).resolves.toEqual({});
    expect(bootDesk).not.toHaveBeenCalled();
  });

  it('boots the hiring desk through the enabled addon composition', async () => {
    const desk = { public: {}, operator: {} };
    bootDesk.mockResolvedValue(desk);
    const { bootAddons } = await import('../src/addons/runtime.js');
    const { config } = await import('../src/config.js');
    const modules = new Set(['desk']);

    await expect(bootAddons(modules, config)).resolves.toEqual({ desk });
    expect(bootDesk).toHaveBeenCalledWith(modules, config.desk);
  });
});
