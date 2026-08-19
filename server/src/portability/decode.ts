/**
 * Validation stage 2 — decode (`architecture/08-import-export-pipeline.md` § Validation stages).
 *
 * UTF-8 with an optional byte-order mark, LF/CRLF/CR line endings, RFC 4180 quoting, and — the
 * point of the whole module — the PHYSICAL line number of every record.
 *
 * The preview reports "row 7 is invalid", and the user then looks at line 7 of their file. That
 * only works if the number survives a note containing an embedded newline and a blank line in the
 * middle of the file, so the number is reconstructed from the parser's own line and empty-line
 * counters rather than from the record ordinal.
 */

import { parse } from 'csv-parse';
import type { Readable } from 'node:stream';

/** One decoded record, tagged with the physical line it starts on. The header is line 1. */
export interface PhysicalRow {
  rowNumber: number;
  values: string[];
}

export type DecodeFailureReason = 'csv_unreadable' | 'csv_empty';

export type DecodeResult =
  | { ok: true; header: PhysicalRow; rows: PhysicalRow[] }
  | { ok: false; reason: DecodeFailureReason };

/** The shape `info: true` yields; typed here so no `any` leaks into the pipeline. */
interface InfoRecord {
  record: string[];
  info: { lines: number; empty_lines: number };
}

/**
 * `record_delimiter` is stated explicitly because the parser otherwise locks onto the first
 * terminator it sees, and a file whose lines end `\r\n` except the last would then swallow the
 * trailing `\n` into the final field. `relax_column_count` keeps a short or long row a ROW-level
 * problem for the codec to describe, not a file-level parse failure.
 */
function createParser(): ReturnType<typeof parse> {
  return parse({
    bom: true,
    encoding: 'utf8',
    columns: false,
    info: true,
    skip_empty_lines: true,
    relax_column_count: true,
    record_delimiter: ['\r\n', '\n', '\r'],
  });
}

/**
 * Stage 2. Reads the whole CSV — bounded by the project duration, hundreds of rows at owner
 * scale — and returns the header row plus the data rows, each with its physical line number.
 */
export async function decodeCsv(stream: Readable): Promise<DecodeResult> {
  const parser = createParser();
  const decoded: PhysicalRow[] = [];

  // `info.lines` is the line the record ENDS on and `info.empty_lines` is a running total of the
  // blank lines skipped so far, so the start line is the previous end plus the blanks in between
  // plus one. That reconstruction is exact for quoted newlines and interleaved blank lines alike.
  let previousEnd = 0;
  let previousEmpty = 0;

  try {
    stream.pipe(parser);
    for await (const item of parser as AsyncIterable<InfoRecord>) {
      const rowNumber = previousEnd + (item.info.empty_lines - previousEmpty) + 1;
      previousEnd = item.info.lines;
      previousEmpty = item.info.empty_lines;
      decoded.push({ rowNumber, values: item.record });
    }
  } catch {
    return { ok: false, reason: 'csv_unreadable' };
  } finally {
    stream.destroy();
  }

  const [header, ...rows] = decoded;
  if (!header) return { ok: false, reason: 'csv_empty' };
  return { ok: true, header, rows };
}
