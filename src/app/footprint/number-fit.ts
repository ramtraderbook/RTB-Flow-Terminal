// RTB: prints one footprint number only when its measured width fits the room left in the column (with the signal end piece reserved).
export function writeFootprintNumber(
  ctx: CanvasRenderingContext2D,
  label: string,
  x: number,
  y: number,
  ink: string,
  left: number,
  right: number,
  signalFit: boolean,
): void {
  const room = ctx.textAlign === 'right' ? x - left : ctx.textAlign === 'left' ? right - x : right - left;
  if (signalFit && ctx.measureText(label).width > room + 1e-6) return;
  ctx.strokeText(label, x, y);
  ctx.fillStyle = ink;
  ctx.fillText(label, x, y);
}
