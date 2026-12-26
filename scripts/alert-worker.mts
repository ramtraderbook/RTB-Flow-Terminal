// The script a browser runs while the page is closed (src/app/away/alert.worker.ts), written to alert-worker.js at the site's root.
//
// It is a file of its own beside the build's: a browser that has it asks for it under the same name for as long as it is wanted, so the name has no
// hash; and it is a plain script, not a module, which not every browser takes for such a worker. So it can import nothing but types.
import fs from 'node:fs';
import { transformWithEsbuild, type Plugin } from 'vite';

export const ALERT_WORKER = 'alert-worker.js';

/** `source` as a script by itself; throws where it would need another file. */
export async function alertWorkerCode(source: string): Promise<string> {
  const { code } = await transformWithEsbuild(source, 'alert.worker.ts', { loader: 'ts', format: 'iife', target: 'es2022', minify: true, sourcemap: false, legalComments: 'none' });
  if (/\brequire\s*\(|\bimport\b|\bexport\b/.test(code)) throw new Error('src/app/away/alert.worker.ts may import nothing but types');
  return code;
}

/** Puts it into a build, and serves it from the development server. */
export function alertWorker(file: string): Plugin {
  const code = (): Promise<string> => alertWorkerCode(fs.readFileSync(file, 'utf8'));
  return {
    name: 'lmf-alert-worker',
    async generateBundle() { this.emitFile({ type: 'asset', fileName: ALERT_WORKER, source: await code() }); },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0] !== `/${ALERT_WORKER}`) { next(); return; }
        code().then(source => { res.setHeader('content-type', 'text/javascript; charset=utf-8'); res.setHeader('cache-control', 'no-cache'); res.end(source); }, next);
      });
    },
  };
}
