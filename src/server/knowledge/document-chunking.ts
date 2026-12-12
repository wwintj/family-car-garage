/**
 * Splits extracted text into searchable chunks that keep their location:
 * page number (PDF), section heading (Markdown) and character offsets within
 * the page. Pure functions, no I/O.
 */

export const TARGET_CHUNK_CHARS = 800;
export const MAX_CHUNK_CHARS = 1500;

export type ExtractedPage = {
  /** 1-based page number, or null for text without pages. */
  pageNumber: number | null;
  text: string;
};

export type ChunkDraft = {
  ordinal: number;
  pageNumber: number | null;
  sectionTitle: string | null;
  charStart: number;
  charEnd: number;
  text: string;
};

type Paragraph = { start: number; end: number; heading: string | null };

const HEADING_PATTERN = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/;
const SENTENCE_END = /[。！？；.!?;]\s*/g;

export function normalizeExtractedText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\u0000/g, "")
    .replace(/[ \t 　]+\n/g, "\n");
}

function findParagraphs(text: string, markdown: boolean): Paragraph[] {
  const paragraphs: Paragraph[] = [];
  const linePattern = /[^\n]*/g;
  let current: Paragraph | null = null;

  for (const match of text.matchAll(linePattern)) {
    const start = match.index;
    const line = match[0];

    if (line.length === 0 && start > 0 && text[start - 1] !== "\n") {
      continue; // matchAll yields an empty match after each line
    }

    const end = start + line.length;
    const heading = markdown ? (HEADING_PATTERN.exec(line)?.[1] ?? null) : null;

    if (line.trim() === "") {
      current = null;
      continue;
    }

    if (heading) {
      paragraphs.push({ start, end, heading: heading.slice(0, 200) });
      current = null;
      continue;
    }

    if (current) {
      current.end = end;
    } else {
      current = { start, end, heading: null };
      paragraphs.push(current);
    }
  }

  return paragraphs;
}

/** Splits an over-long range, preferring sentence ends. */
function splitLongRange(
  text: string,
  start: number,
  end: number,
): [number, number][] {
  const ranges: [number, number][] = [];
  let cursor = start;

  while (end - cursor > MAX_CHUNK_CHARS) {
    const window = text.slice(cursor, cursor + MAX_CHUNK_CHARS);
    let cut = -1;

    for (const match of window.matchAll(SENTENCE_END)) {
      const position = match.index + match[0].length;

      if (position >= TARGET_CHUNK_CHARS / 2) {
        cut = position;
      }
    }

    const length = cut > 0 ? cut : MAX_CHUNK_CHARS;
    ranges.push([cursor, cursor + length]);
    cursor += length;
  }

  ranges.push([cursor, end]);
  return ranges;
}

export function chunkPages(
  pages: ExtractedPage[],
  options: { markdown: boolean },
): ChunkDraft[] {
  const chunks: ChunkDraft[] = [];
  let section: string | null = null;

  for (const page of pages) {
    const text = page.text;
    let pending: { start: number; end: number; section: string | null } | null =
      null;

    const flush = () => {
      if (!pending) {
        return;
      }

      for (const [start, end] of splitLongRange(
        text,
        pending.start,
        pending.end,
      )) {
        const content = text.slice(start, end).trim();

        if (content) {
          chunks.push({
            ordinal: chunks.length,
            pageNumber: page.pageNumber,
            sectionTitle: pending.section,
            charStart: start,
            charEnd: end,
            text: content,
          });
        }
      }

      pending = null;
    };

    for (const paragraph of findParagraphs(text, options.markdown)) {
      if (paragraph.heading) {
        flush();
        section = paragraph.heading;
      }

      if (
        pending &&
        (pending.section !== section ||
          paragraph.end - pending.start > TARGET_CHUNK_CHARS)
      ) {
        flush();
      }

      if (pending) {
        pending.end = paragraph.end;
      } else {
        pending = { start: paragraph.start, end: paragraph.end, section };
      }
    }

    flush();
  }

  return chunks;
}

/** Splits Markdown or plain text with no page structure. */
export function chunkPlainText(text: string, markdown: boolean): ChunkDraft[] {
  return chunkPages(
    [{ pageNumber: null, text: normalizeExtractedText(text) }],
    {
      markdown,
    },
  );
}
