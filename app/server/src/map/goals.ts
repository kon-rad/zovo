export interface Goal {
  code: string;
  horizon: string;
  goal: string;
  due: string | null;
  status: string;
}

/**
 * Goal rows from the goals file: `| W1 | Goal | Measure | Due | Status |`
 * under "This week / month / quarter / year", and `| T1 | Goal |` for ten years.
 */
export function parseGoals(markdown: string): Goal[] {
  const goals: Goal[] = [];
  let horizon = '';
  for (const line of markdown.split('\n')) {
    const h = /^##\s+(.+)$/.exec(line);
    if (h) {
      horizon = h[1]!.replace(/\s*\(.*\)\s*$/, '').trim();
      continue;
    }
    const m = /^\|\s*([WMQYT]\d{1,2})\s*\|(.*)\|\s*$/.exec(line);
    if (!m) continue;
    const cells = m[2]!.split(/(?<!\\)\|/).map((c) => c.trim());
    const isTen = m[1]!.startsWith('T');
    goals.push({
      code: m[1]!,
      horizon,
      goal: cells[0]!.replace(/\*\*/g, ''),
      due: isTen ? null : (cells[2] ?? null),
      status: isTen ? 'long-term' : (cells[3] ?? 'not reported'),
    });
  }
  return goals;
}
