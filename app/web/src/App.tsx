import Config from './routes/Config.js';
import { ZovoMenu } from './components/ZovoMenu.js';
import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAppTimezone } from './lib/useTimezone.js';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import Browse from './routes/Browse.js';
import AddonPage from './routes/AddonPage.js';
import Search from './routes/Search.js';
import VectorSearch from './routes/VectorSearch.js';
import Database from './routes/Database.js';
import Sources from './routes/Sources.js';
import Agents, { OldCardLink } from './routes/agents/Agents.js';
import Cron from './routes/Cron.js';
import Plugins from './routes/Plugins.js';
import { WorkspaceIcon, WorkspaceNav, workspaceSections } from './components/WorkspaceNav.js';
import { currentItem } from './components/NavMenu.js';
import { FEATURE_ROUTES } from './features.js';
import MobileMenu, { MenuButton } from './components/MobileMenu.js';
import Tv from './routes/Tv.js';
import Media from './routes/Media.js';
import Uploads from './routes/Uploads.js';
import Warehouse from './routes/Warehouse.js';
import Fund from './routes/Fund.js';
// three.js is large: the map loads only when it's opened.
const MapPage = lazy(() => import('./routes/Map.js'));
import Login from './routes/Login.js';
import { api, AUTH_EXPIRED_EVENT } from './lib/api.js';
import SearchBox from './components/SearchBox.js';
import Appearance, { useAppearance } from './components/Appearance.js';
import IndexStatus from './components/IndexStatus.js';
import SyncChip from './components/SyncChip.js';
import FriendlyButton from './components/FriendlyButton.js';
import VoiceToggle from './components/VoiceToggle.js';
import ShortcutsHelp from './components/ShortcutsHelp.js';
import ChatButton from './components/chat/ChatButton.js';
// Markdown rendering and the stream client are only needed once the panel opens.
const ChatPanel = lazy(() => import('./components/chat/ChatPanel.js'));
import { available, availableGo, goStep, HELP_CODE, isChord, isKey, target } from './lib/shortcuts.js';

export default function App() {
  const appearance = useAppearance();
  const queryClient = useQueryClient();
  const auth = useQuery({ queryKey: ['auth'], queryFn: api.me, staleTime: Infinity, retry: false });

  // Any 401 mid-session (expired, or logged out on another device) drops back
  // to the login screen instead of leaving a page of error messages.
  useEffect(() => {
    const expired = (): void => {
      queryClient.setQueryData(['auth'], { required: true, authenticated: false });
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, expired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, expired);
  }, [queryClient]);

  if (auth.isPending) return null;
  if (auth.data && !auth.data.authenticated) {
    return (
      <Login
        onSuccess={() => {
          // Nothing fetched while logged out is worth keeping. Drop everything
          // but the auth query, then flip it: clear() would also remove the
          // query this component observes, and invalidating a removed query
          // refetches nothing, which left the page on the login form.
          queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' });
          queryClient.setQueryData(['auth'], { required: true, authenticated: true });
          void queryClient.invalidateQueries({ queryKey: ['auth'] });
        }}
      />
    );
  }
  return <Shell loginRequired={auth.data?.required ?? false} appearance={appearance} />;
}

function Shell({ loginRequired, appearance }: { loginRequired: boolean; appearance: ReturnType<typeof useAppearance> }) {
  const queryClient = useQueryClient();
  // Which optional pages and note links this install has; nothing until it answers.
  const meta = useQuery({ queryKey: ['meta'], queryFn: api.meta, staleTime: Infinity });
  // The vault's time zone for every time helper (lib/time.ts); the browser's until /api/meta answers.
  useAppTimezone();
  const modules = new Set(meta.data?.modules ?? []);
  const moduleKey = (meta.data?.modules ?? []).join(',');
  const shortcuts = useMemo(() => available(new Set(moduleKey.split(','))), [moduleKey]);
  const goShortcuts = useMemo(() => availableGo(new Set(moduleKey.split(','))), [moduleKey]);
  // When `g` was last pressed, for the `g a` style sequences.
  const goArmedAt = useRef<number | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const closeChat = useCallback(() => setChatOpen(false), []);
  const searchRef = useRef<HTMLInputElement>(null);
  const mobileSearchRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const [drawer, setDrawer] = useState<'menu' | 'search' | null>(null);
  const menuOpen = drawer !== null;
  const mobileSearchButton = useRef<HTMLButtonElement>(null);
  const closeMenu = useCallback(() => setDrawer(null), []);
  const mobileMenuId = useId();
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const openChat = useCallback(() => setChatOpen(true), []);
  const sections = workspaceSections(modules, meta.data, openChat);
  const here = currentItem(sections, location.pathname);

  const mobileSearch = useCallback(() => {
    setDrawer('search');
    mobileSearchRef.current?.focus();
  }, []);

  async function logout(): Promise<void> {
    await api.logout().catch(() => {});
    // Same rule as login: keep the auth query alive so App sees the change.
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' });
    queryClient.setQueryData(['auth'], { required: true, authenticated: false });
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (window.matchMedia?.('(max-width: 47.999rem)')?.matches) {
          mobileSearch();
          return;
        }
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (event.repeat) return;
      if (!isChord(event)) {
        // `g` then a letter, no modifier held: g a opens the areas.
        if (event.defaultPrevented) return;
        const step = goStep(event, goArmedAt.current, Date.now(), goShortcuts);
        goArmedAt.current = step.armedAt;
        if (step.to) {
          event.preventDefault();
          setHelpOpen(false);
          navigate(step.to);
        }
        return;
      }
      if (isKey(event, HELP_CODE)) {
        event.preventDefault();
        setHelpOpen((o) => !o);
        return;
      }
      const to = target(event, shortcuts);
      if (to) {
        event.preventDefault();
        setHelpOpen(false);
        navigate(to);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate, shortcuts, goShortcuts, mobileSearch]);

  return (
    <div className="flex h-full flex-col">
      <a href="#workspace-main" className="workspace-skip">Skip to content</a>
      <header className="app-header relative flex shrink-0 items-center border-b border-[var(--rule)]">
        <Link to="/" className="inline-flex min-h-11 shrink-0 items-center gap-2 text-lg font-semibold tracking-tight">
          <img src="/zovo.svg" width="28" height="28" alt="" />Zovo
        </Link>

        {/* The phone drawer holds search, navigation and status. */}
        {here && (
          <span className="min-w-0 flex-1 truncate text-base text-[var(--ink-dim)] md:hidden">
            {here.label}
          </span>
        )}

        <div className="hidden min-w-0 flex-1 flex-wrap items-center gap-[var(--space)] md:flex">
          <SearchBox
            inputRef={searchRef}
            onSubmit={(q) => navigate(`/search?q=${encodeURIComponent(q)}`)}
          />

          {/* Only where a launch script is configured; the server never mounts the route. */}
          {!loginRequired && meta.data?.robot && <FriendlyButton />}
          {loginRequired && (
            <button type="button" onClick={() => void logout()} className="rounded px-2 py-1 text-[var(--ink-dim)] hover:text-[var(--ink)]">
              Log out
            </button>
          )}

          {/* This machine's voice: the Claude Code spoken-alert switch. Never on a server. */}
          {!loginRequired && modules.has('voice') && (
            <div className="shrink-0 border-l border-[var(--rule)] pl-3">
              <VoiceToggle />
            </div>
          )}

          <div className="shrink-0 border-l border-[var(--rule)] pl-3 text-xs">
            <IndexStatus />
          </div>

          {/* This machine's vault sync; hidden where none is installed. */}
          <SyncChip />

          <div className="ml-auto flex shrink-0 items-center gap-2">
            {/* chat module: the assistant over the vault, in a panel over any page. */}
            {modules.has('chat') && <ChatButton open={chatOpen} onClick={() => setChatOpen((o) => !o)} />}
            <ShortcutsHelp shortcuts={shortcuts} go={goShortcuts} open={helpOpen} onOpenChange={setHelpOpen} build={meta.data} />
          </div>
        </div>
        <div className="ml-auto flex shrink-0 items-center">
          <ZovoMenu />
          <button ref={mobileSearchButton} type="button" className="inline-grid h-11 w-11 place-items-center md:hidden"
            aria-label="Open search" aria-haspopup="dialog" aria-controls={mobileMenuId} onClick={mobileSearch}>
            <WorkspaceIcon path="/vector-search" />
          </button>
          <MenuButton ref={menuButtonRef} open={menuOpen} onToggle={() => setDrawer(menuOpen ? null : 'menu')} controls={mobileMenuId} />
        </div>
      </header>

      {modules.has('chat') && chatOpen && (
        <Suspense fallback={null}><ChatPanel onClose={closeChat} /></Suspense>
      )}

      <MobileMenu
        id={mobileMenuId}
        open={menuOpen}
        onClose={closeMenu}
        opener={drawer === 'search' ? mobileSearchButton : menuButtonRef}
        initialFocus={drawer === 'search' ? mobileSearchRef : undefined}
        sections={sections}
        search={<SearchBox inputRef={mobileSearchRef} onSubmit={(q) => navigate(`/search?q=${encodeURIComponent(q)}`)} />}
        footer={
          <>
            <div className="text-xs"><IndexStatus /></div>
            <SyncChip />
            {loginRequired && (
              <button type="button" onClick={() => void logout()} className="min-h-11 rounded border border-[var(--rule)] px-3 text-left text-base">
                Log out
              </button>
            )}
          </>
        }
      />

      <div className="flex min-h-0 flex-1">
        <WorkspaceNav sections={sections} />
        {/* Phone: a page with no scroll box of its own scrolls here, under the header, never the whole document. */}
        <main id="workspace-main" tabIndex={-1} className="min-w-0 min-h-0 flex-1 max-md:overflow-y-auto">
          <Routes>
            <Route path="/settings/plugins" element={<Plugins />} />
            <Route path="/settings" element={<div className="zovo-settings">
              <h1 className="workspace-title">Settings</h1>
              <p>Appearance changes apply immediately in this browser.</p>
              <Appearance {...appearance} inline />
              <Link className="appearance-control" to="/settings/plugins">Manage plugins →</Link>
              <Link className="appearance-control" to="/config">Edit configuration files →</Link>
            </div>} />
            <Route path="/config" element={<Config />} />
            <Route path="/" element={<Browse />} />
            <Route path="/file/*" element={<Browse />} />
            <Route path="/search" element={<Search />} />
            <Route path="/vector-search" element={<VectorSearch />} />
            <Route path="/database" element={<Database />} />
            <Route path="/sources" element={<Sources />} />
            {/* Module pages: off means not routed, so they fall through to "No such page" like their API 404s. */}
            {modules.has('agents') && <Route path="/agents/*" element={<Agents />} />}
            {modules.has('agents') && <Route path="/cron" element={<Cron />} />}
            {modules.has('agents') && <Route path="/cron/:profile/:jobId" element={<Cron />} />}
            {/* Old Hermes kanban links still land on the board when the agents module is off. */}
            {!modules.has('agents') && <Route path="/agents/board/:taskId" element={<OldCardLink />} />}
            {!modules.has('agents') && <Route path="/agents/board" element={<Navigate to="/board" replace />} />}
            {/* Core features' pages, for the modules that are on (features.tsx; the nav comes from the server's manifests). */}
            {[...modules].flatMap((m) => FEATURE_ROUTES[m] ?? [])}
            {(meta.data?.nav ?? []).filter(({ path }) => /^\/addons\/[a-z][a-z0-9-]*$/.test(path)).map(({ path }) => (
              <Route key={path} path={path} element={<AddonPage id={path.slice('/addons/'.length)} />} />
            ))}
            {modules.has('tv') && <Route path="/tv" element={<Tv />} />}
            {modules.has('media') && <Route path="/media" element={<Media />} />}
            {modules.has('uploads') && <Route path="/uploads" element={<Uploads />} />}
            {modules.has('warehouse') && <Route path="/warehouse" element={<Warehouse />} />}
            {modules.has('warehouse') && <Route path="/warehouse/:tab" element={<Warehouse />} />}
            {modules.has('fund') && <Route path="/fund" element={<Fund />} />}
            {/* The page was /argo-tv before the engine port; old kiosk URLs land on /tv. */}
            {modules.has('tv') && <Route path="/argo-tv" element={<Navigate to={`/tv${location.search}`} replace />} />}
            {modules.has('map') && (
              <Route path="/map" element={<Suspense fallback={<p role="status" className="p-6">Loading Brain Map…</p>}><MapPage /></Suspense>} />
            )}
            <Route
              path="*"
              element={
                <div className="p-6 text-[var(--ink-dim)]">
                  No such page: <code>{location.pathname}</code>
                </div>
              }
            />
          </Routes>
        </main>
      </div>
    </div>
  );
}
