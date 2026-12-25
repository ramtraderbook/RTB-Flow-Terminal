import { t } from '../../i18n.ts';
import { colorOf } from '../paint.ts';
import type { Handle, Projection } from '../geometry.ts';
import type { Drawing } from '../model.ts';
import { entryFor, toolOf } from './all.ts';
import { Ctx } from './context.ts';
import { kit, type KitBook, type KitEnv } from './hook.ts';
import { insideShapes, paintShapes, strokesOfShapes, type Shape } from './shapes.ts';
import { least, most, stepsOf, type Figure } from './tool.ts';

/** The toolbox as the drawing code sees it (hook.ts): the tools of all.ts behind one door, with what a drawing looks like kept until something changes. */
const kept = new WeakMap<Drawing, { key: string; env: KitEnv; shapes: Shape[] }>();
/** What a drawing looks like on a plot. A tool draws itself from its second point on, or from its first where it takes only one. */
export function shapesOf(d: Drawing, pr: Projection, draft = false, env: KitEnv = kit.env): Shape[] {
  const tool = toolOf(d.tool); if (!tool) return [];
  const key = `${pr.w}|${pr.h}|${pr.t(0)}|${pr.t(pr.w)}|${pr.p(0)}|${pr.p(pr.h)}|${draft}`, held = kept.get(d); if (held && held.key === key && held.env.days === env.days && held.env.cost === env.cost) return held.shapes;
  const c = new Ctx(d, pr, env, draft); if (d.points.length >= Math.min(2, least(tool))) tool.build(c); if (!draft) kept.set(d, { key, env, shapes: c.shapes }); return c.shapes;
}
export function figuresOf(d: Drawing, pr: Projection, env: KitEnv = kit.env): Figure[] { const tool = toolOf(d.tool); return tool?.figures && d.points.length >= least(tool) ? tool.figures(new Ctx(d, pr, env)) : []; }

export const book: KitBook = {
  known: id => toolOf(id) !== null,
  name: d => entryFor(d)?.name() ?? t('Tool not available on this page'),
  least: id => { const x = toolOf(id); return x ? least(x) : 1; },
  most: id => { const x = toolOf(id); return x ? most(x) : 1; },
  pen: id => toolOf(id)?.pen ?? false,
  fresh(id) {
    const x = toolOf(id); if (!x) return {}; const look = x.look ?? {}, opts: Record<string, string | number | boolean> = {}; for (const [k, o] of Object.entries(x.opts ?? {})) opts[k] = o.start;
    return { tool: id, opts, style: { color: look.color ?? 'blue', width: look.width ?? 2, dashed: look.dashed ?? false }, extendLeft: look.left ?? false, extendRight: look.right ?? false, text: look.text ?? '', ...(x.ruler === 'growth' ? { ruler: 'growth' as const } : {}) };
  },
  ruled: id => { const x = toolOf(id); return x !== null && x.ruler !== 'none'; },
  settle(d, pr) { const x = toolOf(d.tool); return x?.settle ? x.settle(d, pr) : d; },
  step(id, n) { const x = toolOf(id), all = x ? stepsOf(x) : []; return all[Math.min(n, all.length - 1)] ?? t('The next point'); },
  strokes: (d, pr) => strokesOfShapes(shapesOf(d, pr), pr.w, pr.h),
  inside: (d, q, pr) => insideShapes(q, shapesOf(d, pr)),
  handles(d, pr): Handle[] { const x = toolOf(d.tool); if (!x) return []; if (x.handles) return x.handles(new Ctx(d, pr, kit.env)); return d.points.map((q, i) => ({ x: pr.x(q.t), y: pr.y(q.p), t: [i], p: [i] })); },
  paint(ctx, d, pr, p, alpha, draft) { paintShapes(ctx, shapesOf(d, pr, draft), p, colorOf(d.style.color, p), d.style.width, d.style.dashed, alpha, pr.w, pr.h, pr.taken); },
};
