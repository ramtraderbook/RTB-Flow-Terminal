// Whether a publication says what it changed (What's new, src/app/news/): run by .github/workflows/pages.yml before it builds a push to master.
//
//   node build/tools/scripts/news-check.mjs                what is about to be pushed, against origin/master
//   node build/tools/scripts/news-check.mjs --since <sha>  against that commit
//   node build/tools/scripts/news-check.mjs --published    in the workflow: against the last commit that was published
//
// A script cannot tell whether a visitor would notice a change, so it asks for a decision: commits that change the page come with an entry, or
// say themselves that there is nothing to notice, by a line of their message: "News: none, <why>". A commit that is pushed already is answered
// for by a later one that names it: "News: none for 1a2b3c4, <why>". Without either the push is not published, and the message says what to do.
//
// It stops nothing it cannot judge: where the commits cannot be read (a rewritten history, GitHub not answering) it says so and lets it pass.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export interface Commit { sha: string; message: string; files: readonly { status: string; path: string }[] }

const ENTRIES = 'src/app/news/entries/';
/** What the published page is made of. The local server (src/server/) is not in it, and the list itself is not news. */
const ofThePage = (path: string): boolean => (path.startsWith('src/') || path.startsWith('crates/')) && !path.startsWith('src/server/') && !path.startsWith('src/app/news/');

/** The commits of `git log --no-merges --no-renames --name-status --format=%x00%H%x00%B%x00`, newest first. */
export function readLog(log: string): Commit[] {
  const parts = log.split('\0'), out: Commit[] = [];
  for (let i = 1; i + 2 < parts.length; i += 3) {
    const files = parts[i + 2]!.split('\n').map(line => line.split('\t')).filter(cells => cells.length >= 2).map(cells => ({ status: cells[0]!, path: cells[1]! }));
    out.push({ sha: parts[i]!.trim(), message: parts[i + 1]!, files });
  }
  return out;
}

/** The commits a message's "News: none" answers for: the ones it names, else its own (`own`). A line without a reason answers for none. */
export function answeredBy(message: string, own: string): string[] {
  const out: string[] = [];
  for (const [, named, why] of message.matchAll(/^News: none(?: for ([0-9a-f]{7,40}(?:,? (?:and )?[0-9a-f]{7,40}\b)*))?[,:] *(\S.*)$/gim)) {
    if (!why) continue;
    out.push(...named?.match(/[0-9a-f]{7,40}/gi)?.map(sha => sha.toLowerCase()) ?? [own]);
  }
  return out;
}

/** The commits that change the page and say nothing about it; none where an entry comes with them. */
export function unsaid(commits: readonly Commit[]): Commit[] {
  if (commits.some(({ files }) => files.some(({ status, path }) => path.startsWith(ENTRIES) && status !== 'D'))) return [];
  const answered = commits.flatMap(({ message, sha }) => answeredBy(message, sha));
  return commits.filter(({ sha, files }) => files.some(({ path }) => ofThePage(path)) && !answered.some(each => sha.startsWith(each)));
}

/** What to tell whoever pushed. */
export const advice = (commits: readonly Commit[]): string => [
  'These commits change the page, and no entry of What\'s new says what a visitor will notice:',
  ...commits.map(({ sha, message }) => `  ${sha.slice(0, 8)} ${message.trim().split('\n')[0]}`),
  '',
  'This is not published. Push one of these, and it will be:',
  `  - an entry: a file in ${ENTRIES}, in all twelve languages (AGENTS.md, "Every change a visitor can notice"; docs/reference.md, "What's new");`,
  '  - where a visitor would notice nothing, a commit (it may be empty) whose message has this line of its own:',
  `      News: none for ${commits.map(({ sha }) => sha.slice(0, 8)).join(', ')}, <why>`,
].join('\n');

const git = (...args: string[]): string => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });

/** The commit of the last run of this workflow that published; null where GitHub does not say. */
async function published(): Promise<string | null> {
  const { GITHUB_REPOSITORY: repository, GITHUB_TOKEN: token, GITHUB_API_URL: api = 'https://api.github.com' } = process.env;
  const response = await fetch(`${api}/repos/${repository}/actions/workflows/pages.yml/runs?branch=master&status=success&per_page=1`,
    { headers: { accept: 'application/vnd.github+json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) return null;
  const sha = (await response.json() as { workflow_runs?: { head_sha?: unknown }[] }).workflow_runs?.[0]?.head_sha;
  return typeof sha === 'string' && /^[0-9a-f]{40}$/.test(sha) ? sha : null;
}

async function main(args: readonly string[]): Promise<void> {
  let commits: Commit[], since: string | null;
  try {
    const at = args.indexOf('--since');
    since = args.includes('--published') ? await published() : at >= 0 ? args[at + 1] ?? null : 'origin/master';
    if (since === null) throw new Error('the last published commit is not known');
    // Throws where it is not a commit this one was built on.
    git('merge-base', '--is-ancestor', since, 'HEAD');
    commits = readLog(git('log', '--no-merges', '--no-renames', '--name-status', '--format=%x00%H%x00%B%x00', `${since}..HEAD`));
  } catch (error) {
    console.log(`::warning::What's new was not checked: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
    return;
  }
  const missing = unsaid(commits);
  if (!missing.length) { console.log(`What's new: ${commits.length} commits since ${since.slice(0, 13)}, nothing left unsaid.`); return; }
  console.error(advice(missing));
  if (process.env.GITHUB_ACTIONS) console.log('::error::Not published: no entry of What\'s new comes with this change. The log says what to push.');
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
