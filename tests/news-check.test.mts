import test from 'node:test';
import assert from 'node:assert/strict';
import { advice, answeredBy, readLog, unsaid, type Commit } from '../scripts/news-check.mts';

const A = 'a'.repeat(40), B = `1234567${'b'.repeat(33)}`, C = `89abcde${'c'.repeat(33)}`;
const commit = (sha: string, message: string, ...files: string[]): Commit => ({ sha, message, files: files.map(file => ({ status: file.startsWith('-') ? 'D' : 'A', path: file.replace(/^-/, '') })) });
const ENTRY = 'src/app/news/entries/2026-12-17-a-change.json';
const left = (...commits: Commit[]): string[] => unsaid(commits).map(({ sha }) => sha);

test('a change of the page needs an entry, and one entry is enough for what is published with it', () => {
  assert.deepEqual(left(commit(A, 'feat: a pane', 'src/app/main.ts')), [A]);
  assert.deepEqual(left(commit(A, 'feat: a pane', 'src/app/main.ts', ENTRY)), []);
  assert.deepEqual(left(commit(B, 'docs: its entry', ENTRY), commit(A, 'feat: a pane', 'src/shared/flow.ts')), []);
  assert.deepEqual(left(commit(A, 'feat: a pane', 'src/app/main.ts', `-${ENTRY}`)), [A], 'an entry taken away says nothing');
  assert.deepEqual(left(commit(A, 'fix: the kernels', 'crates/hlm-kernels/src/lib.rs')), [A]);
});

test('what is not in the published page needs none', () => {
  assert.deepEqual(left(commit(A, 'fix: x', 'src/server/v2/api.mts', 'docs/reference.md', 'tests/a.test.mts', 'AGENTS.md', '.github/workflows/pages.yml')), []);
  assert.deepEqual(left(commit(A, 'fix: the list itself', 'src/app/news/panel.ts')), []);
  assert.deepEqual(left(), []);
});

test('"News: none" answers for its own commit, or for those it names, and gives a reason', () => {
  assert.deepEqual(left(commit(A, 'refactor: x\n\nNews: none, nothing to see.\n\nCo-Authored-By: Someone <a@b.c>', 'src/app/main.ts')), []);
  assert.deepEqual(left(commit(B, 'refactor: y\n\nNews: none, nothing to see', 'src/app/dom.ts'), commit(A, 'feat: a pane', 'src/app/main.ts')), [A], 'not for the commit before it');
  assert.deepEqual(left(commit(A, 'chore: say so\n\nNews: none for 1234567, 89abcde, inside only'), commit(B, 'x', 'src/app/a.ts'), commit(C, 'y', 'src/app/b.ts')), []);
  assert.deepEqual(left(commit(A, 'chore: say so\n\nNews: none for 1234567, inside only'), commit(B, 'x', 'src/app/a.ts'), commit(C, 'y', 'src/app/b.ts')), [C]);
  for (const message of ['x\n\nNews: none', 'x\n\nNews: none,', 'x\n\nNews: none for 1234567', 'x: News: none, in the first line']) assert.deepEqual(answeredBy(message, A), [], message);
});

test('the message names the commits and both ways on, and the line it gives is one it takes', () => {
  const text = advice([commit(B, 'feat: a pane\n\nMore.', 'src/app/a.ts'), commit(C, 'fix: b', 'src/app/b.ts')]);
  assert.match(text, /1234567b feat: a pane\n/); assert.match(text, /src\/app\/news\/entries\//);
  const line = text.split('\n').at(-1)!.trim().replace('<why>', 'inside only');
  assert.deepEqual(answeredBy(`chore: say so\n\n${line}`, A), ['1234567b', '89abcdec']);
});

test('a log of git is read: messages of several lines, commits without files', () => {
  const log = `\0${A}\0feat: a\n\nNews: none, b\n\0\n\nM\tsrc/app/main.ts\nA\tdocs/x.md\n\0${B}\0empty\n\0\n`;
  assert.deepEqual(readLog(log), [
    { sha: A, message: 'feat: a\n\nNews: none, b\n', files: [{ status: 'M', path: 'src/app/main.ts' }, { status: 'A', path: 'docs/x.md' }] },
    { sha: B, message: 'empty\n', files: [] }]);
  assert.deepEqual(readLog(''), []);
});
