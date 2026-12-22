/** The long history's files, fetched, read and merged beside the page (`archive-client.ts`). */
import { ArchiveColumns } from './archive-source.ts';
import { buffersOf, type ArchiveIn, type ArchiveOut } from './archive-protocol.ts';

const scope = self as unknown as { onmessage: ((event: MessageEvent<ArchiveIn>) => void) | null; postMessage(message: ArchiveOut, transfer?: Transferable[]): void };
let archive: ArchiveColumns | null = null;

scope.onmessage = event => {
  const message = event.data;
  if (message.type === 'init') {
    archive = new ArchiveColumns(message.base, message.sameOriginOnly
      ? (url, init) => fetch(url, { ...init, mode: 'same-origin', redirect: 'error' }) : undefined);
    archive.onChange = change => scope.postMessage({ type: 'change', change });
    archive.setInfo(message.info, message.silent === true);
  } else if (message.type === 'info') archive?.setInfo(message.info, message.silent === true);
  else if (message.type === 'view') archive?.view(message.stepMs, message.windows, message.focus);
  else {
    try {
      const frame = archive ? archive.extend(message.frame, message.from, message.to, message.stepMs, message.grids, message.gapsOnly === true, message.cacheOnly === true, message.onlyIds) : message.frame;
      scope.postMessage({ type: 'extended', id: message.id, frame }, buffersOf(frame));
    } catch (error) { scope.postMessage({ type: 'failed', id: message.id, error: error instanceof Error ? error.message : String(error) }); }
  }
};
