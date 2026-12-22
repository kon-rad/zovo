import './daily-work.css';
import { Link, useLocation } from 'react-router-dom';
import Tree from '../components/Tree.js';
import FileView from '../components/FileView.js';
import FolderView from '../components/FolderView.js';

/** `/file/Areas/work/note.md` → `Areas/work/note.md`. */
function pathFromLocation(pathname: string): string {
  if (!pathname.startsWith('/file/')) return '';
  return pathname
    .slice('/file/'.length)
    .split('/')
    .map((seg) => {
      try {
        return decodeURIComponent(seg);
      } catch {
        return seg;
      }
    })
    .join('/');
}

export default function Browse() {
  const { pathname } = useLocation();
  const path = pathFromLocation(pathname);

  return (
    <div className="knowledge-workspace flex h-full">
      {/* Phone width: the tree OR the note, never both squeezed side by side.
          The Browse link in the header gets back to the tree. */}
      <aside
        className={`w-full shrink-0 overflow-y-auto border-r border-[var(--rule)] bg-[var(--paper-sunk)] md:block md:w-72 ${path ? 'hidden' : ''}`}
      >
        <Tree selectedPath={path} />
      </aside>
      <section className={`min-w-0 flex-1 overflow-y-auto md:block ${path ? '' : 'hidden'}`}>
        {path ? (
          path.endsWith('/') ? <FolderView key={path} path={path.replace(/\/+$/, '')} /> : <FileView key={path} path={path} />
        ) : (
          <div className="flex min-h-full flex-col items-center justify-center gap-4 p-6 text-center text-[var(--ink-dim)]">
            <svg width="56" height="56" viewBox="0 0 56 56" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true" className="text-[var(--accent)]">
              <path d="M6 11q12-4 22 3 10-7 22-3v33q-12-4-22 2-10-6-22-2zM28 14v32" />
              <path d="M12 19q5-1 10 1m-10 6q5-1 10 1m12-7q5-2 10-1m-10 8q5-2 10-1" />
            </svg>
            <h1 className="workspace-title text-[var(--ink)]">Knowledge Base</h1>
            <p>
              Pick a note from the tree to read, edit or assign work to an agent.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <Link className="workspace-control workspace-primary" to="/search">Search notes</Link>
              <Link className="workspace-control" to="/map">Explore Brain Map</Link>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
