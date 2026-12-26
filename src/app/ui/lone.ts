/**
 * A button that shows only a drawing, made in code. The drawing is a picture as large as its button, so that it stands in the middle at every
 * scale of the screen: an `<svg>` put into the button, or a small box in the middle of it, is moved to whole pixels by itself and stands up to a
 * pixel off at 125 and 150 % (lone-marks.css, which draws it, says how that comes and lists the buttons whose drawing the stylesheets name).
 */
const made = new Map<string, string>();

/** The marks more than one part of the page makes (24 x 24). */
export const CROSS = '<path d="M6 6l12 12M18 6L6 18"/>';

/** Show `paths` (the shapes of an `<svg>` 24 x 24, all in the button's own colour) alone on `button`, `size` CSS pixels across, its lines `stroke` of the 24 thick. Called again, it changes the drawing. */
export function lone<T extends HTMLElement>(button: T, paths: string, size = 16, stroke = 1.7): T {
  button.classList.add('lone'); button.style.setProperty('--lone', loneMark(paths, size, stroke)); return button;
}

/** The picture itself, as a value of `--lone`: it has no size of its own and takes the button's; the drawing is written into its middle at its size. */
export function loneMark(paths: string, size: number, stroke: number): string {
  const key = `${size} ${stroke} ${paths}`, kept = made.get(key); if (kept) return kept;
  const shapes = paths.replaceAll('"', "'").replaceAll('currentColor', 'black'), half = -size / 2;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg'><svg x='50%' y='50%' overflow='visible'><svg x='${half}' y='${half}' width='${size}' height='${size}' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='${stroke}' stroke-linecap='round' stroke-linejoin='round'>${shapes}</svg></svg></svg>`;
  const mark = `url("data:image/svg+xml,${svg.replaceAll('%', '%25').replaceAll('#', '%23').replaceAll('<', '%3C').replaceAll('>', '%3E')}")`; made.set(key, mark); return mark;
}
