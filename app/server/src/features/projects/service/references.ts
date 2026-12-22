import { query } from '../../../db.js';
import { ALIAS_ENDS, Slug, TrackerError } from './common.js';

/** True when `slug` names an area. The board and org CLIs use it to read an old `--project <area>`. */
export async function isArea(slug: string): Promise<boolean> {
  if (!Slug.safeParse(slug).success) return false;
  const { rowCount } = await query(`SELECT 1 FROM areas WHERE slug = $1`, [slug]);
  return Boolean(rowCount);
}

/** Who a card, a message or a fact is about, as a caller named it: new words, old words, or a mix. */
export interface TrackerRefInput {
  area?: string | null;
  project?: string | null;
  /** The pre-rename name for a project. */
  feature?: string | null;
}

/**
 * Reads an area/project pair from a caller that may still speak the pre-rename words, for as
 * long as the aliases last (ALIAS_ENDS):
 *
 *   - `feature` is the old name for a project. With it, a `project` given without an `area`
 *     is the old name for the area: `--project a --feature f` is `--area a --project f`.
 *   - a `project` alone that names an area is an old `--project <area>`: it is read as the area.
 *
 * Each of these warns, naming the new spelling. After the window they are refused with the
 * same text. A `project` alone that is not an area is left as it is: the caller is told it
 * needs its area, by the code that checks the pair.
 */
export async function resolveTrackerRef(
  ref: TrackerRefInput,
  opts: { warn?: (line: string) => void; now?: Date } = {},
): Promise<{ area?: string; project?: string }> {
  const warn = opts.warn ?? ((line: string) => console.error(line));
  const open = (opts.now ?? new Date()).toISOString().slice(0, 10) < ALIAS_ENDS;
  const old = (was: string, is: string): void => {
    if (!open) throw new TrackerError(`${was} ended on ${ALIAS_ENDS}. Use ${is}.`);
    warn(`warning: ${was} is now ${is}. The old spelling works until ${ALIAS_ENDS}.`);
  };
  let area = ref.area ?? undefined;
  let project = ref.project ?? undefined;
  if (ref.feature) {
    if (area && project && project !== ref.feature) throw new TrackerError('give the project once: --area <a> --project <p> (--feature is the old name for --project)');
    if (!area && project) {
      old(`--project ${project} --feature ${ref.feature}`, `--area ${project} --project ${ref.feature}`);
      area = project;
    } else {
      old(`--feature ${ref.feature}`, `--project ${ref.feature}`);
    }
    project = ref.feature;
  } else if (project && !area && (await isArea(project))) {
    old(`--project ${project} (an area)`, `--area ${project}`);
    area = project;
    project = undefined;
  }
  return { ...(area ? { area } : {}), ...(project ? { project } : {}) };
}
