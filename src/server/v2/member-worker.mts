import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { AskError, type Args } from './mcp-ask.mts';
import type { McpToolResult } from './mcp.mts';
import { HostedMarkets } from './hosted-markets.mts';
import { Downloads } from './member-downloads.mts';
import { MEMBER_CALLS } from './member-tools.mts';
import { MemberError, Upstream } from './member-upstream.mts';

/**
 * The thread a member's questions are answered on (member.mts starts it at the first one): reading this site's servers, taking their files
 * apart and writing the downloads never hold the recorder's own thread. Questions about the markets the site's server records for everyone
 * (`hosted`, hosted-markets.mts) are answered here too, without a membership.
 */
export type ToMemberWorker = { t: 'pass'; pass: string | null } | { t: 'call'; id: number; name: string; args: Args; hosted?: true };
/** `status`: what went wrong, for the main side to act on; '' for an answer. */
export interface FromMemberWorker { id: number; text: string; isError: boolean; status: string }

export async function answerMember(up: Upstream, downloads: Downloads, name: string, args: Args, hosted?: HostedMarkets): Promise<McpToolResult & { status: string }> {
  try {
    const result = hosted ? await hosted.answer(name, args) : name === 'download_data' ? await downloads.start(args) : name === 'get_download' ? await downloads.status(args) : name === 'cancel_download' ? await downloads.cancel() : await MEMBER_CALLS[name]!(up, args);
    return { ...result, status: '' };
  } catch (error) {
    if (error instanceof AskError) return { text: JSON.stringify({ error: error.message }), isError: true, status: 'bad_request' };
    if (error instanceof MemberError) return { text: JSON.stringify({ status: error.status, error: error.message }), isError: true, status: error.status };
    // Never the error itself: it could name an address.
    return { text: JSON.stringify({ error: 'the answer could not be worked out; the call can be tried again' }), isError: true, status: 'internal' };
  }
}

if (!isMainThread && parentPort && (workerData as { memberRoot?: unknown } | null)?.memberRoot) {
  const port = parentPort, up = new Upstream(), downloads = new Downloads(up, { root: String((workerData as { memberRoot: unknown }).memberRoot) }), markets = new HostedMarkets();
  port.on('message', (m: ToMemberWorker) => {
    if (m.t === 'pass') { up.setPass(m.pass); if (m.pass === null) downloads.stop(); return; }
    void answerMember(up, downloads, m.name, m.args, m.hosted ? markets : undefined).then(r => { port.postMessage({ id: m.id, text: r.text, isError: r.isError === true, status: r.status } satisfies FromMemberWorker); });
  });
}
