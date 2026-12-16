import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CONNECT_APPS, MCP_NAME, connectPrompt, connectPromptText, healthUrl, mcpUrl } from '../src/app/ai-connect/prompt.ts';
import { recorderPort } from '../src/app/ai-connect/panel.ts';
import { replyLine } from '../src/app/run-local/prompt.ts';
import { LOCAL_SERVICE, readHealth } from '../src/app/served.ts';
import { leadWords } from '../src/app/status-leads.ts';
import { LANGUAGES } from '../src/app/i18n.ts';
import { SECTIONS } from '../src/app/guide/content.ts';
import { MCP_PATH } from '../src/server/v2/mcp.mts';
import { MEMBER_PATH } from '../src/server/v2/member.mts';
import { AI_MEMBER_KEY, AI_MEMBER_URL, AiMember, readMemberState } from '../src/app/ai-connect/member.ts';
import { backedKey } from '../src/app/backup.ts';
import type { PlusState } from '../src/app/plus/pass.ts';
import { mcpTools, type McpData } from '../src/server/v2/mcp-tools.mts';

const read = (...parts: string[]): string => fs.readFileSync(path.join(process.cwd(), ...parts), 'utf8');
const PROMPT = connectPromptText(8787);

test('the prompt names the door on the recorder\'s own port, what its health answer says, and the tool to call first', () => {
  assert.equal(mcpUrl(8787), 'http://127.0.0.1:8787/mcp');
  assert.equal(mcpUrl(8788, '/mcp'), 'http://127.0.0.1:8788/mcp');
  assert.equal(healthUrl(8788), 'http://127.0.0.1:8788/api/health');
  assert.match(PROMPT, /^Connect yourself to LiquidityMapperFast on my computer/);
  assert.ok(PROMPT.includes('MCP server (Streamable HTTP, no login or key): http://127.0.0.1:8787/mcp\n'));
  assert.ok(PROMPT.includes('Open http://127.0.0.1:8787/api/health.'));
  assert.ok(PROMPT.includes(`"service":"${LOCAL_SERVICE}"`) && PROMPT.includes(`"mcp":"${MCP_PATH}"`));
  assert.ok(read('src', 'server', 'v2', 'api.mts').includes('mcp: door ? MCP_PATH : null, port: req.socket.localPort'), 'what the health answer carries');
  // The tool the prompt calls is one the recorder offers.
  const tools = mcpTools({} as McpData).map(tool => tool.name);
  assert.ok(tools.includes('get_coverage'));
  assert.ok(PROMPT.includes('call get_coverage'));
  // Another port is named everywhere the address is.
  const other = connectPromptText(9000);
  assert.ok(!other.includes('8787') && other.includes('http://127.0.0.1:9000/mcp') && other.includes('http://127.0.0.1:9000/api/health'));
});

test('the prompt keeps the app inside its bounds and covers the ways it can go wrong', () => {
  for (const rule of [
    'running in the same environment as the recorder', 'From WSL, a container, a virtual machine or a remote session',
    'If you are a chat in a browser or run in the cloud, you cannot reach 127.0.0.1 on my computer',
    "If your sandbox blocks a step, that does not mean the recorder is down: ask for my approval to run it outside the sandbox through your tool's own approval request",
    "check that command's help first", 'Edit a settings file only if there is no command, and ask me first', 'never replace the file',
    'Do not change the recorder, its folder, its data or any .env file', 'never make it reachable from outside this computer',
    'List your MCP servers', 'ask me before you replace it', 'for my user rather than one project',
    'do not send requests to the address by hand', 'start it again with npm run live',
  ]) assert.ok(PROMPT.includes(rule), rule);
  assert.ok(!/HyperLiquidMap/i.test(PROMPT), 'the project is named by its own name');
  // One line a step, steps 1 to 5 in order, and every "step n" points at one of them.
  assert.deepEqual([...PROMPT.matchAll(/^(\d)\. /gm)].map(m => Number(m[1])), [1, 2, 3, 4, 5]);
  for (const target of [...PROMPT.matchAll(/step (\d)/g)].map(m => Number(m[1]))) assert.ok(target >= 1 && target <= 5);
  // ASCII but for nothing: an app's terminal or a pasted chat may not keep other characters.
  assert.ok(/^[\x20-\x7e\n]*$/.test(PROMPT));
});

test('each app\'s own line, the same in the prompt and the panel', () => {
  const url = mcpUrl(8787);
  assert.deepEqual(CONNECT_APPS.map(({ app, command }) => [app, command(url)]), [
    ['Claude Code', 'claude mcp add --transport http --scope user liquiditymapper http://127.0.0.1:8787/mcp'],
    ['Codex', 'codex mcp add liquiditymapper --url http://127.0.0.1:8787/mcp'],
    ['Gemini CLI', 'gemini mcp add --transport http --scope user liquiditymapper http://127.0.0.1:8787/mcp'],
    ['Antigravity CLI', 'agy mcp add liquiditymapper http://127.0.0.1:8787/mcp'],
  ]);
  assert.equal(MCP_NAME, 'liquiditymapper');
  for (const { app, command } of CONNECT_APPS) assert.ok(PROMPT.includes(`   ${app}: ${command(url)}\n`), app);
  // An editor is told what to add, never given a whole settings file to paste over its other servers.
  assert.ok(PROMPT.includes('An editor (VS Code, Cursor and others): in its MCP settings, a server reached over HTTP with this name and address.'));
  assert.ok(!/mcpServers|"servers"/.test(PROMPT));
  const panel = read('src', 'app', 'ai-connect', 'panel.ts');
  assert.ok(panel.includes('CONNECT_APPS.map') && panel.includes('mcpUrl(port, ctx.served.mcp)'));
  assert.ok(panel.includes("showGuide('connect-ai')"));
});

test('a page in another language asks for answers in it; an English page adds nothing', () => {
  assert.equal(connectPrompt(8787, '/mcp', 'en', 'English'), PROMPT);
  for (const { code, name } of LANGUAGES.filter(l => l.code !== 'en')) assert.equal(connectPrompt(8787, '/mcp', code, name), `${PROMPT}\n\n${replyLine(code, name)}`);
});

test('what the health answer says about the server the page came from', () => {
  assert.deepEqual(readHealth({ ok: true, service: LOCAL_SERVICE, mode: 'live-capable', now: 1, mcp: '/mcp', port: 8787 }), { local: true, mcp: '/mcp', port: 8787, failed: false });
  assert.deepEqual(readHealth({ ok: true, service: LOCAL_SERVICE, mcp: null }), { local: true, mcp: null, port: null, failed: false }, 'a recorder with the door off');
  assert.deepEqual(readHealth({ ok: true, service: LOCAL_SERVICE }), { local: true, mcp: null, port: null, failed: false }, 'a recorder from before the door');
  assert.deepEqual(readHealth({ ok: true, service: 'something-else', mcp: '/mcp', port: 80 }), { local: false, mcp: null, port: null, failed: false });
  for (const body of [null, 'ok', [], { ok: 'true', service: LOCAL_SERVICE }]) assert.equal(readHealth(body).local, false, JSON.stringify(body));
  assert.equal(readHealth({ ok: true, service: LOCAL_SERVICE, mcp: 'http://elsewhere/mcp' }).mcp, null, 'a path on this server only');
  for (const port of [0, -1, 65_536, 1.5, '8787']) assert.equal(readHealth({ ok: true, service: LOCAL_SERVICE, port }).port, null, String(port));
  // The address names the recorder's own port: the one it says, else the page's.
  assert.equal(recorderPort({ port: 8787 }, { port: '5173', protocol: 'http:' }), 8787, 'a page through the development proxy');
  assert.equal(recorderPort({ port: null }, { port: '8788', protocol: 'http:' }), 8788);
  assert.equal(recorderPort({ port: null }, { port: '', protocol: 'http:' }), 80);
  assert.equal(recorderPort({ port: null }, { port: '', protocol: 'https:' }), 443);
});

test('the status bar\'s first buttons: both words, then Connect AI\'s goes, then Run locally\'s', () => {
  const asked: number[] = [];
  const widths = { 2: 900, 1: 820, 0: 780 } as Record<number, number>;
  const need = (words: number): number => { asked.push(words); return widths[words]!; };
  assert.equal(leadWords(2, need, 1000), 2);
  assert.equal(leadWords(2, need, 850), 1);
  assert.equal(leadWords(2, need, 800), 0, 'the marks alone, where even one word does not fit');
  assert.equal(leadWords(2, need, 900.4), 2, 'half a pixel of rounding');
  assert.deepEqual(asked, [2, 2, 1, 2, 1, 2], 'most words first, one fewer at a time');
  assert.equal(leadWords(2, () => 0, 1000), null, 'not measured (a phone): no answer');
  const main = read('src', 'app', 'main.ts');
  assert.ok(main.includes('new StatusLeads(statusbar, [runLocal.root, connectAi.root])'), 'Run locally first: its word is the last to go');
  assert.ok(main.includes('toolbar.hostStatusControls(statusbar.controls, statusbar.notices, [runLocal.root, connectAi.root])'));
});

test('the guide has the section the panel links to, and says what the feature is first', () => {
  const section = SECTIONS.find(s => s.id === 'connect-ai');
  assert.ok(section, 'the guide has the section');
  const first = section.blocks[0];
  assert.ok(first?.t === 'p' && first.text.startsWith('**Connect AI**'));
});

// ---- The membership for the person's AI ------------------------------------------------------------------------------------------------

function aiMember(start: { pass: string | null; state?: PlusState; on?: boolean }) {
  const kept = new Map<string, string>(start.on ? [[AI_MEMBER_KEY, '1']] : []), asked: string[] = [], recorder: { pass: string | null; down: boolean; old?: boolean; meanwhile?: () => void } = { pass: null, down: false };
  const plus = { held: start.pass, pass: () => plus.held, get passEnds() { return plus.held === null ? null : 5_000; }, state: start.state ?? 'on' };
  const member = new AiMember(plus, {
    storage: { getItem: k => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, v); }, removeItem: k => { kept.delete(k); } },
    fetch: async (url, init) => {
      asked.push(`${init.method} ${init.body ?? ''}`.trim());
      assert.equal(url, AI_MEMBER_URL);
      recorder.meanwhile?.();
      if (recorder.down) throw new Error('down');
      if (recorder.old) return new Response('{"error":"not found"}', { status: 404 });
      if (init.method === 'POST') recorder.pass = (JSON.parse(String(init.body)) as { pass: string }).pass;
      if (init.method === 'DELETE') recorder.pass = null;
      return new Response(JSON.stringify({ connected: recorder.pass !== null, level: 10, until: 5_000 }));
    },
  });
  return { member, plus, recorder, asked, kept };
}

test('the recorder gets the pass only once the person said so, again when it changed or was forgotten, and forgets it when told', async () => {
  assert.equal(`/${AI_MEMBER_URL}`, MEMBER_PATH);
  const { member, plus, recorder, asked, kept } = aiMember({ pass: 'p1' });
  await member.sync();
  assert.deepEqual([asked, member.allowed], [[], false]);
  await member.set(true);
  assert.deepEqual(asked, ['POST {"pass":"p1","until":5000}']);
  assert.ok(member.state.connected && member.allowed && kept.get(AI_MEMBER_KEY) === '1');
  await member.sync();
  assert.equal(asked[1], 'GET', 'the same pass is not sent again');
  recorder.pass = null;   // started again
  await member.sync();
  assert.equal(recorder.pass, 'p1');
  plus.held = 'p2';
  await member.sync();
  assert.equal(recorder.pass, 'p2');
  // A pass being renewed is not a membership that ended.
  plus.held = null; plus.state = 'checking';
  await member.sync();
  assert.equal(recorder.pass, 'p2');
  plus.state = 'none';
  await member.sync();
  assert.equal(recorder.pass, null, 'logged out');
  plus.held = 'p3'; plus.state = 'on';
  await member.sync();
  await member.set(false);
  assert.deepEqual([recorder.pass, member.allowed, member.state.connected], [null, false, false]);
  const n = asked.length;
  await member.sync();
  assert.equal(asked.length, n, 'nothing more is asked');
  // Taken back while the recorder does not answer: it is told once it does.
  await member.set(true);
  recorder.down = true;
  await member.set(false);
  assert.equal(recorder.pass, 'p3');
  recorder.down = false;
  await member.sync();
  assert.equal(recorder.pass, null);
});

/** A window whose clock the test moves: the one timer the member has set, and how long it was to wait. */
function fakeWindow(t: TestContext): { waits: () => number[]; fire(): void } {
  const saved = (globalThis as { window?: unknown }).window, timers = new Map<number, { f: () => void; ms: number }>();
  let ids = 0;
  (globalThis as { window?: unknown }).window = { setTimeout: (f: () => void, ms: number) => { timers.set(++ids, { f, ms }); return ids; }, clearTimeout: (id: number) => { timers.delete(id); }, addEventListener() {} };
  t.after(() => { (globalThis as { window?: unknown }).window = saved; });
  return { waits: () => [...timers.values()].map(x => x.ms), fire() { for (const [id, x] of [...timers]) { timers.delete(id); x.f(); } } };
}
const settled = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

test('a recorder that takes a membership is looked at every 3 minutes, every 20 seconds while it does not answer, one clock at a time', async t => {
  const window = fakeWindow(t), { member, recorder, asked } = aiMember({ pass: 'p1', on: true });
  recorder.old = true;
  member.start({ subscribe: () => () => {} } as never); await settled();
  assert.deepEqual([asked.length, window.waits()], [1, [180_000]]);
  for (let i = 0; i < 20; i++) { window.fire(); await settled(); }
  assert.deepEqual([asked.length, window.waits()], [1, [180_000]], 'an hour: not asked again');
  // Updated and started again, and not answering yet: tried again as soon as any that does not answer.
  recorder.old = false; recorder.down = true;
  member.newer(); await settled();
  assert.deepEqual([asked.map(x => x.split(' ')[0]), member.failed, window.waits()], [['POST', 'POST'], true, [20_000]], 'handed over again, without a look first');
  recorder.down = false;
  window.fire(); await settled();
  assert.deepEqual([recorder.pass, window.waits()], ['p1', [180_000]]);
  const before = asked.length;
  member.newer(); await settled();
  assert.deepEqual([asked.length, window.waits()], [before, [180_000]], 'its socket came back: nothing more is asked');
});

test('a recorder from before the membership (404) is asked once and said as too old, not as one that does not answer; a newer one is asked again', async t => {
  fakeWindow(t);
  const { member, plus, recorder, asked } = aiMember({ pass: 'p1', on: true });
  recorder.old = true;
  for (let i = 0; i < 500; i++) await member.sync();
  assert.deepEqual([asked.length, member.older, member.failed], [1, true, false]);
  await member.set(false); await member.set(true);
  plus.held = null; plus.state = 'none'; await member.sync();
  plus.held = 'p2'; plus.state = 'on'; await member.sync();
  assert.equal(asked.length, 1, 'switched off and on, logged out and in: it holds no pass');
  recorder.old = false;
  member.newer(); await settled();
  assert.deepEqual([recorder.pass, member.older, member.state.connected], ['p2', false, true], 'at once, not at the next look');
  const n = asked.length;
  member.newer();
  await member.sync();
  assert.equal(asked.length, n + 1, 'one that has the route is looked at as before');
  // Started again from an older copy: the look finds no route, and nothing is handed over after it.
  recorder.old = true;
  const before = asked.length;
  await member.sync(); await member.sync();
  assert.deepEqual([asked.slice(before), member.older, member.state.connected], [['GET'], true, false]);
  // Switched off in another tab while the answer of a recorder without the route was on its way: nothing is owed there.
  const other = aiMember({ pass: 'p1', on: true });
  other.recorder.old = true; other.recorder.meanwhile = () => { other.kept.delete(AI_MEMBER_KEY); };
  await other.member.sync(); await other.member.sync();
  assert.deepEqual([other.asked.length, other.member.allowed, other.member.failed], [1, false, false]);
  // One that did not answer, and then has no such route: too old, no longer one that does not answer.
  const down = aiMember({ pass: 'p1', on: true });
  down.recorder.down = true; await down.member.sync();
  down.recorder.down = false; down.recorder.old = true; await down.member.sync();
  assert.deepEqual([down.member.older, down.member.failed], [true, false]);
  // The 404 of the recorder before, landing after a newer one answered the page: one that did not answer, asked again.
  const late = aiMember({ pass: 'p1', on: true });
  late.recorder.old = true; late.recorder.meanwhile = () => { late.member.newer(); };
  await late.member.sync();
  assert.deepEqual([late.member.older, late.member.failed], [false, true]);
});

test('a recorder that does not answer is said and asked again; a choice another tab made counts', async () => {
  const { member, recorder, kept } = aiMember({ pass: 'p1', on: true });
  recorder.down = true;
  let told = 0;
  member.onChange(() => { told++; });
  await member.sync();
  assert.deepEqual([member.failed, told], [true, 1]);
  recorder.down = false;
  await member.sync();
  assert.deepEqual([member.failed, recorder.pass], [false, 'p1']);
  kept.delete(AI_MEMBER_KEY);
  await member.sync();
  assert.equal(recorder.pass, null);
  assert.ok(!backedKey(AI_MEMBER_KEY), 'the choice never travels in a backup');
  assert.equal(readMemberState({ connected: 'yes' }), null);
  assert.equal(readMemberState(null), null);
});
