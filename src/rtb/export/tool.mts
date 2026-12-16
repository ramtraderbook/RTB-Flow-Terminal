import { AskError, fit, refusal } from '../../server/v2/mcp-ask.mts';
import type { McpTool } from '../../server/v2/mcp.mts';
import { MAX_PROFILE_INSTRUMENTS } from '../../shared/footprint.ts';
import { timeSchema } from '../server/mcp-inputs.mts';
import { exportCsv, type ExportData } from './csv.mts';
import { COLUMNS } from './schema.mts';

const price = { type: 'number', exclusiveMinimum: 0 };
export function csvTool(data: ExportData): McpTool {
  return { name: 'rtb_export_csv', title: 'Export local recorder data as CSV',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    description: 'Save a bounded dataset from recorded live data and published archives under data/exports. Returns a local folder and manifest summary, never the CSV contents. Depth requires a price window and step.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['dataset', 'from', 'to'], properties: {
      dataset: { type: 'string', enum: Object.keys(COLUMNS) }, from: timeSchema, to: timeSchema,
      instrument: { type: 'string' }, instruments: { type: 'array', minItems: 1, maxItems: MAX_PROFILE_INSTRUMENTS, items: { type: 'string' } },
      gzip: { type: 'boolean', default: false }, price_from: price, price_to: price, price_step: price,
    } },
    async run(args) {
      try {
        const { folder, manifest } = await exportCsv(data, args);
        const { dataset, file, from, to, rows, markets, sources, gaps, omittedSourceSpans, omittedGaps } = manifest;
        return fit({ folder, manifest: 'manifest.json', dataset, file, from, to, rows, marketCount: markets.length,
          sourceSpanCount: sources.length + omittedSourceSpans, gapCount: gaps.length + omittedGaps });
      } catch (error) {
        // Filesystem errors can mention private paths and archive details. Only return deliberate validation messages.
        return refusal(error instanceof AskError ? error : new AskError('CSV export failed while reading recordings or writing the local export'));
      }
    },
  };
}
