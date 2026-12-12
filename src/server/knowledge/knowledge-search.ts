import "server-only";

import { Prisma } from "@/generated/prisma/client";
import {
  MIN_SEARCH_QUERY_CHARS,
  type DocumentCategoryName,
  type KnowledgeSearchHitDto,
  type TrustLevelName,
} from "@/lib/knowledge-types";
import { getPrismaClient } from "@/server/db/prisma";

import { knowledgeVehicleWhere, type KnowledgeViewer } from "./knowledge-actor";
import { KnowledgeError } from "./knowledge-errors";

export const MAX_SEARCH_HITS = 30;
const SNIPPET_BEFORE = 50;
const SNIPPET_AFTER = 110;

/**
 * Turns user input into a BOOLEAN MODE expression in which every term is a
 * required phrase. Operator characters are stripped, so input cannot change
 * the query's meaning. Terms shorter than the ngram size are ignored.
 */
export function buildSearchTerms(query: string): string[] {
  return [
    ...new Set(
      query
        .replace(/[+\-<>()~*"@\\]/g, " ")
        .split(/\s+/)
        .map((term) => term.trim())
        .filter((term) => Array.from(term).length >= MIN_SEARCH_QUERY_CHARS),
    ),
  ].slice(0, 8);
}

export function toBooleanExpression(terms: string[]): string {
  return terms.map((term) => `+"${term}"`).join(" ");
}

export function buildSnippet(text: string, terms: string[]): string {
  const compact = text.replace(/\s+/g, " ").trim();
  const lower = compact.toLowerCase();
  const positions = terms
    .map((term) => lower.indexOf(term.toLowerCase()))
    .filter((position) => position >= 0);
  const hit = positions.length > 0 ? Math.min(...positions) : 0;
  const start = Math.max(0, hit - SNIPPET_BEFORE);
  const end = Math.min(compact.length, hit + SNIPPET_AFTER);

  return `${start > 0 ? "…" : ""}${compact.slice(start, end)}${end < compact.length ? "…" : ""}`;
}

type SearchRow = {
  chunkId: string;
  pageNumber: number | null;
  sectionTitle: string | null;
  text: string;
  versionNumber: number;
  documentId: string;
  title: string;
  trustLevel: TrustLevelName;
  category: DocumentCategoryName;
  vehicleId: string;
};

export async function searchKnowledge(
  viewer: Pick<KnowledgeViewer, "id" | "role">,
  query: string,
  options: { vehicleId?: string } = {},
): Promise<KnowledgeSearchHitDto[]> {
  const terms = buildSearchTerms(query);

  if (terms.length === 0) {
    throw new KnowledgeError("QUERY_TOO_SHORT");
  }

  const prisma = getPrismaClient();
  // Authorisation before the query: only vehicles this user may see.
  const vehicles = await prisma.vehicle.findMany({
    where: {
      ...knowledgeVehicleWhere(viewer),
      ...(options.vehicleId ? { id: options.vehicleId } : {}),
    },
    select: { id: true, name: true },
  });

  if (vehicles.length === 0) {
    return [];
  }

  const expression = toBooleanExpression(terms);
  const rows = await prisma.$queryRaw<SearchRow[]>`
    SELECT c.id AS chunkId, c.pageNumber, c.sectionTitle, c.text,
           v.versionNumber, d.id AS documentId, d.title, d.trustLevel,
           d.category, d.vehicleId
    FROM DocumentChunk c
    JOIN DocumentVersion v ON v.id = c.versionId
    JOIN Document d ON d.id = v.documentId
    WHERE MATCH(c.text) AGAINST (${expression} IN BOOLEAN MODE)
      AND d.isArchived = false
      AND d.vehicleId IN (${Prisma.join(vehicles.map((vehicle) => vehicle.id))})
      AND v.versionNumber = (
        SELECT MAX(v2.versionNumber) FROM DocumentVersion v2
        WHERE v2.documentId = d.id AND v2.parseStatus = 'PARSED'
      )
    ORDER BY MATCH(c.text) AGAINST (${expression} IN BOOLEAN MODE) DESC, c.ordinal ASC
    LIMIT ${MAX_SEARCH_HITS}
  `;

  // Authorisation after the query: drop anything outside the allowed set.
  const names = new Map(vehicles.map((vehicle) => [vehicle.id, vehicle.name]));

  return rows
    .filter((row) => names.has(row.vehicleId))
    .map((row) => ({
      chunkId: row.chunkId,
      documentId: row.documentId,
      documentTitle: row.title,
      trustLevel: row.trustLevel,
      category: row.category,
      vehicleId: row.vehicleId,
      vehicleName: names.get(row.vehicleId)!,
      versionNumber: Number(row.versionNumber),
      pageNumber: row.pageNumber === null ? null : Number(row.pageNumber),
      sectionTitle: row.sectionTitle,
      snippet: buildSnippet(row.text, terms),
    }));
}
