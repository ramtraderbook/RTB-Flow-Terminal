/**
 * The presentation sheet as the page fetches it (plus/panel.ts imports this file on demand, never with the page): its styles, the sheet
 * (sheet.ts), and the demo mounted in its stage once it opens: the interactive demo with the page's own levels control on the demo's store
 * (`demoControl`: never the visitor's settings, no Split), its scenes those of the tiers while they are on, and the feature pictures. Kept apart from sheet.ts so that the sheet itself
 * can be tested without styles.
 */
import './present.css';
import './sheet.css';
import { mountDemo, mountSide, mountVisuals } from './demo/index.ts';
import { plusTiers } from './config.ts';
import { demoControl } from './demo-levels.ts';
import { mountPro, warmPro } from './pro-pictures.ts';
import { demoWith, openSheet } from './sheet.ts';

demoWith((stage, visuals) => {
  if (plusTiers()) window.setTimeout(warmPro, 900);
  // A phone's sheet under the tiers has no demo to work (sheet.ts): its groups' picture is the Liq tab's ladder, split as the Liq tab splits it.
  if (!stage) {
    const side = mountSide(visuals.groups), pictures = mountVisuals({ ...visuals, groups: null }, { tiers: true });
    return { destroy: () => { side.destroy(); pictures.destroy(); } };
  }
  const demo = mountDemo(stage, { control: demoControl, tiers: plusTiers() });
  const pictures = mountVisuals(visuals, { tiers: plusTiers() });
  return { destroy: () => { demo.destroy(); pictures.destroy(); } };
}, mountPro);

export { openSheet };
