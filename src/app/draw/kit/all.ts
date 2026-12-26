import type { Drawing, DrawKind } from '../model.ts';
import { t } from '../../i18n.ts';
import { CHANNELS } from './tools/channels.ts';
import { CYCLES } from './tools/cycles.ts';
import { FIB } from './tools/fib.ts';
import { FORKS } from './tools/forks.ts';
import { FORMS_TOOLS } from './tools/forms.ts';
import { GANN } from './tools/gann.ts';
import { LINES } from './tools/lines.ts';
import { MEASURE } from './tools/measure.ts';
import { NOTES } from './tools/notes.ts';
import { PATTERNS } from './tools/patterns.ts';
import { PROJECT } from './tools/project.ts';
import { VOLUME } from './tools/volume.ts';
import { WAVES } from './tools/waves.ts';
import type { Family, Tool } from './tool.ts';

/**
 * Every tool there is, and the list a person picks from: the tools of the toolbox beside the page's own eight (a level, a trend line, a box …),
 * some of them twice under the names people look for. A tool's id is written in saved drawings and never changes; one that is ever taken out stays
 * readable, so what somebody drew years ago is still there.
 */
export const TOOLS: readonly Tool[] = [...LINES, ...CHANNELS, ...FORKS, ...FIB, ...GANN, ...WAVES, ...PATTERNS, ...CYCLES, ...PROJECT, ...MEASURE, ...VOLUME, ...FORMS_TOOLS, ...NOTES];
const byId = new Map(TOOLS.map(x => [x.id, x]));
export const toolOf = (id: string | undefined): Tool | null => id === undefined ? null : byId.get(id) ?? null;

/** What a new drawing is given besides its points, where it is more than the kind's own defaults. */
export type Preset = Partial<Pick<Drawing, 'tool' | 'opts' | 'extendLeft' | 'extendRight' | 'ruler'>>;
export interface Entry { readonly id: string; readonly family: Family; readonly kind: DrawKind; readonly preset: Preset; name(): string; says(): string; readonly glyph: string; readonly btc: boolean; readonly tool: Tool | null }
const own = (id: string, family: Family, kind: DrawKind, name: () => string, says: () => string, glyph: string, preset: Preset = {}): Entry => ({ id, family, kind, preset, name, says, glyph, btc: false, tool: null });
const kit = (x: Tool): Entry => ({ id: x.id, family: x.family, kind: 'kit', preset: { tool: x.id }, name: x.name, says: x.says, glyph: x.glyph, btc: x.btc ?? false, tool: x });
const fork = (form: string, name: () => string, says: () => string, glyph: string): Entry => ({ ...kit(byId.get('fork')!), id: `fork-${form}`, preset: { tool: 'fork', opts: { form } }, name, says, glyph });

const OWN: readonly Entry[] = [
  own('trend', 'lines', 'trend', () => t('Trend line'), () => t('A line through two turns, straight in growth on this chart. Its card counts how often the market turned at it since, compared with a line drawn anywhere.'), '<path d="M4 19 20 5"/><circle cx="7" cy="16.4" r="1.7"/><circle cx="17" cy="7.6" r="1.7"/>', { extendRight: true }),
  own('segment', 'lines', 'trend', () => t('Line between two points'), () => t('Ends where you stop.'), '<path d="M6 17 18 7"/><circle cx="6" cy="17" r="1.7"/><circle cx="18" cy="7" r="1.7"/>', { extendRight: false }),
  own('endless', 'lines', 'trend', () => t('Line both ways'), () => t('Extends to both sides.'), '<path d="M2 21 22 3"/><circle cx="9" cy="14.7" r="1.7"/><circle cx="15" cy="9.3" r="1.7"/>', { extendLeft: true, extendRight: true }),
  own('level', 'lines', 'level', () => t('Price level'), () => t('One price, all the way across. It can ring a bell.'), '<path d="M3 12h18"/><circle cx="8" cy="12" r="1.8"/>'),
  own('levelfrom', 'lines', 'level', () => t('Level from here'), () => t('One price from a day onwards.'), '<path d="M5.4 12h15"/><circle cx="5.4" cy="12" r="1.8"/>', { extendLeft: false }),
  own('vline', 'lines', 'vline', () => t('Day line'), () => t('One day, from top to bottom.'), '<path d="M12 3v18"/><circle cx="12" cy="8" r="1.8"/>'),
];
const CHANNEL = own('channel', 'channels', 'channel', () => t('Parallel channel'), () => t('A line and its parallel, with a middle line between them.'), '<path d="M4 14.5 20 4.5M4 19.5l16-10"/><circle cx="8" cy="12" r="1.5"/>', { extendRight: true });
const POSITION = own('position', 'project', 'position', () => t('Long or short'), () => t('An entry, a stop and a target: shows risk against gain.'), '<path d="M4 5h16v7H4zM4 12h16v7H4z"/><path d="M4 12h16"/>');
const BOX = own('zone', 'forms', 'zone', () => t('Box'), () => t('A range of time and price. It can ring a bell when the price enters it.'), '<path d="M4 7h16v10H4z"/>');
const NOTE = own('note', 'notes', 'note', () => t('Note'), () => t('Your note in a box, pinned to a chart point.'), '<path d="M5 4h14v12l-4 4H5z"/><path d="M8 9h8M8 13h5"/>');

const of = (f: Family): Entry[] => TOOLS.filter(x => x.family === f && x.id !== 'fork').map(kit);
export const ENTRIES: readonly Entry[] = [
  ...OWN, ...of('lines'), CHANNEL, ...of('channels'),
  fork('andrews', () => t('Andrews’ pitchfork'), () => t('From the first turn through the middle of the next two. Checks all four forms to show which one matched the market since.'), '<path d="M3 20.5 21 9.5M10 9.5l11-6M13 20.5l8-5"/><path d="m10 9.5 3 11"/>'),
  fork('schiff', () => t('Schiff pitchfork'), () => t('The handle starts half way in price to the second turn, so it is flatter for a move losing speed.'), '<path d="M3 16.5 21 10.5M10 7.5l11-4M13 20.5l8-3"/><path d="m10 7.5 3 13"/>'),
  fork('modified', () => t('Modified Schiff pitchfork'), () => t('The handle starts half way to the second turn in price and in time.'), '<path d="M7 15.5 21 10.5M10 7.5l11-4M13 20.5l8-3"/><path d="m10 7.5 3 13"/><path d="M3 20.5 7 15.5" stroke-dasharray="1.5 2"/>'),
  fork('inside', () => t('Inside pitchfork'), () => t('From the middle of the first leg through the third turn.'), '<path d="M6 10 21 14M9 2l12 3M3 17l18 5"/><path d="M3 17 9 2"/>'),
  ...of('forks'), ...of('fib'), ...of('gann'), ...of('waves'), ...of('patterns'), ...of('cycles'), POSITION, ...of('project'), ...of('measure'), ...of('volume'), BOX, ...of('forms'), NOTE, ...of('notes'),
];
const entries = new Map(ENTRIES.map(x => [x.id, x]));
export const entryOf = (id: string): Entry | null => entries.get(id) ?? null;
/** The entry a drawing was, or could have been, made with: for its name and its picture. */
export function entryFor(d: Pick<Drawing, 'kind' | 'tool' | 'opts' | 'extendLeft' | 'extendRight'>): Entry | null {
  if (d.kind === 'kit') return d.tool === 'fork' ? entryOf(`fork-${String(d.opts?.form ?? 'andrews')}`) : entryOf(d.tool ?? '');
  if (d.kind === 'trend') return entryOf(d.extendLeft && d.extendRight ? 'endless' : d.extendRight ? 'trend' : 'segment');
  return d.kind === 'level' && !d.extendLeft ? entryOf('levelfrom') : ENTRIES.find(x => x.kind === d.kind && x.tool === null) ?? null;
}
