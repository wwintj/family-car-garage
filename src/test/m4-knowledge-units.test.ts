import { createHash } from "node:crypto";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { MAX_SEARCH_QUERY_CHARS, formatFileSize } from "@/lib/knowledge-types";
import {
  createStorageKey,
  detectFileType,
  sanitizeFileName,
  storagePathFor,
  writeStreamToTemp,
} from "@/server/knowledge/attachment-files";
import { getAttachmentMaxBytes } from "@/server/knowledge/attachment-management";
import {
  MAX_CHUNK_CHARS,
  chunkPages,
  chunkPlainText,
  normalizeExtractedText,
} from "@/server/knowledge/document-chunking";
import { getDocumentDiscoveryStatus } from "@/server/knowledge/document-discovery";
import { KnowledgeError } from "@/server/knowledge/knowledge-errors";
import { contentDisposition } from "@/server/knowledge/knowledge-http";
import {
  buildSearchTerms,
  buildSnippet,
  toBooleanExpression,
} from "@/server/knowledge/knowledge-search";
import {
  aiExtractionRequestSchema,
  createDocumentSchema,
  createRuleDraftSchema,
  documentMetaSchema,
  ruleDraftFieldsSchema,
  updateRuleDraftSchema,
} from "@/server/knowledge/knowledge-validation";
import {
  extractPdfText,
  PdfExtractionError,
} from "@/server/knowledge/pdf-extract";
import { interpretExtractionOutput } from "@/server/knowledge/rule-draft-management";

const scratch = mkdtempSync(path.join(tmpdir(), "fcg-m4-units-"));

afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

function listFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const full = path.join(directory, name);
    return statSync(full).isDirectory() ? listFiles(full) : [full];
  });
}

async function* chunksOf(...parts: Array<string | Buffer>) {
  for (const part of parts) {
    yield typeof part === "string" ? Buffer.from(part) : part;
  }
}

async function expectKnowledgeError(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toBeInstanceOf(KnowledgeError);
  await expect(promise).rejects.toMatchObject({ code });
}

/**
 * Minimal PDF whose text uses a Type0 / Identity-H font with a ToUnicode
 * map, which is how CJK manuals are usually encoded.
 */
function buildPdf(pages: string[]): Buffer {
  const chars = [...new Set(pages.join("").replaceAll("\n", ""))];
  const cid = new Map(chars.map((char, index) => [char, index + 1]));
  const hex4 = (value: number) => value.toString(16).padStart(4, "0");
  const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /X def 1 begincodespacerange <0000> <FFFF> endcodespacerange ${chars.length} beginbfchar ${chars
    .map(
      (char) => `<${hex4(cid.get(char) ?? 0)}> <${hex4(char.charCodeAt(0))}>`,
    )
    .join(
      " ",
    )} endbfchar endcmap CMapName currentdict /CMap defineresource pop end end`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, index) => `${6 + index * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type0 /BaseFont /Fake /Encoding /Identity-H /DescendantFonts [4 0 R] /ToUnicode 5 0 R >>",
    "<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Fake /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor << /Type /FontDescriptor /FontName /Fake /Flags 4 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 1000 /Descent 0 /CapHeight 1000 /StemV 80 >> /DW 1000 >>",
    `<< /Length ${cmap.length} >>\nstream\n${cmap}\nendstream`,
  ];

  pages.forEach((text, index) => {
    const ops = text
      .split("\n")
      .map(
        (line, row) =>
          `BT /F1 12 Tf 50 ${750 - row * 20} Td <${[...line].map((char) => hex4(cid.get(char) ?? 0)).join("")}> Tj ET`,
      )
      .join("\n");
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${7 + index * 2} 0 R >>`,
      `<< /Length ${Buffer.byteLength(ops, "latin1")} >>\nstream\n${ops}\nendstream`,
    );
  });

  let out = "%PDF-1.7\n";
  const offsets: number[] = [];

  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(out, "latin1"));
    out += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });

  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join(
      "",
    )}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

  return Buffer.from(out, "latin1");
}

describe("M4 attachment files", () => {
  it("storage keys are random 32-hex names", () => {
    const keys = new Set(Array.from({ length: 50 }, createStorageKey));

    expect(keys.size).toBe(50);
    for (const key of keys) {
      expect(key).toMatch(/^[0-9a-f]{32}$/);
    }
  });

  it("storage paths never leave the private root", () => {
    const key = createStorageKey();
    const resolved = storagePathFor(scratch, key);

    expect(resolved.startsWith(path.resolve(scratch) + path.sep)).toBe(true);
    expect(resolved.endsWith(key)).toBe(true);

    for (const bad of [
      "../etc/passwd",
      "..",
      "",
      "ABCDEF",
      `${key}/..`,
      `${key.slice(0, 31)}/`,
    ]) {
      expect(() => storagePathFor(scratch, bad), bad).toThrow(KnowledgeError);
    }
  });

  it("sanitizes display names", () => {
    expect(sanitizeFileName("../../etc/passwd")).toBe("passwd");
    expect(sanitizeFileName("C:\\Users\\x\\保养手册.pdf")).toBe("保养手册.pdf");
    expect(sanitizeFileName("a\u0000b\u202ecod.exe.pdf")).toBe("abcod.exe.pdf");
    expect(sanitizeFileName("   ")).toBe("未命名文件");
    expect(sanitizeFileName("...hidden")).toBe("hidden");
    expect(sanitizeFileName("")).toBe("未命名文件");

    const long = sanitizeFileName(`${"很长".repeat(200)}.pdf`);
    expect(Array.from(long)).toHaveLength(200);
    expect(long.endsWith(".pdf")).toBe(true);
  });

  it("detects types from content, never from the claimed name", () => {
    const none = () => null;
    const text = (value: string) => () => Buffer.from(value);

    expect(detectFileType(Buffer.from("%PDF-1.7\n"), "x.txt", none)).toBe(
      "application/pdf",
    );
    expect(
      detectFileType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), "a.pdf", none),
    ).toBe("image/jpeg");
    expect(
      detectFileType(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        "a.jpg",
        none,
      ),
    ).toBe("image/png");
    expect(
      detectFileType(Buffer.from("RIFF\0\0\0\0WEBPVP8 "), "a.png", none),
    ).toBe("image/webp");
    expect(
      detectFileType(
        Buffer.from("机油"),
        "notes.md",
        text("# 机油\n每 1 万公里"),
      ),
    ).toBe("text/markdown");
    expect(detectFileType(Buffer.from("机油"), "notes.txt", text("机油"))).toBe(
      "text/plain",
    );
    // An HTML or script file is just text: it is stored and served as text/plain.
    expect(
      detectFileType(
        Buffer.from("<script>"),
        "x.html",
        text("<script>alert(1)</script>"),
      ),
    ).toBe("text/plain");
    // Executables, archives, invalid UTF-8 and binary control bytes are refused.
    expect(
      detectFileType(Buffer.from("MZ\x90\0"), "a.pdf", text("MZ\x90\0")),
    ).toBeNull();
    expect(
      detectFileType(Buffer.from("PK\x03\x04"), "a.pdf", () =>
        Buffer.from([0x50, 0x4b, 3, 4]),
      ),
    ).toBeNull();
    expect(
      detectFileType(Buffer.from([0xc3, 0x28]), "a.txt", () =>
        Buffer.from([0xc3, 0x28]),
      ),
    ).toBeNull();
    // A text file too large to read whole is not accepted as text.
    expect(detectFileType(Buffer.from("plain"), "a.txt", none)).toBeNull();
  });

  it("streams to a private temp file with a hash and head", async () => {
    const dir = path.join(scratch, "temp-ok");
    const upload = await writeStreamToTemp(
      chunksOf("%PDF-", "1.7 body"),
      dir,
      1024,
    );

    expect(upload.sizeBytes).toBe(13);
    expect(upload.sha256).toBe(
      createHash("sha256").update("%PDF-1.7 body").digest("hex"),
    );
    expect(upload.head.toString()).toBe("%PDF-1.7 body");
    expect(statSync(upload.tempPath).mode & 0o777).toBe(0o600);
    expect(statSync(dir).mode & 0o777).toBe(0o700);
  });

  it("aborts oversize and empty uploads and leaves nothing behind", async () => {
    const dir = path.join(scratch, "temp-fail");

    await expectKnowledgeError(
      writeStreamToTemp(chunksOf("12345", "67890", "1"), dir, 10),
      "TOO_LARGE",
    );
    await expectKnowledgeError(
      writeStreamToTemp(chunksOf(), dir, 10),
      "EMPTY_FILE",
    );
    expect(readdirSync(dir)).toEqual([]);
  });

  it("the size cap can be lowered but never raised", () => {
    const max = 50 * 1024 * 1024;
    const env = (value: string) =>
      ({ ATTACHMENT_MAX_BYTES: value }) as unknown as NodeJS.ProcessEnv;

    expect(getAttachmentMaxBytes(env(""))).toBe(max);
    expect(getAttachmentMaxBytes(env("1048576"))).toBe(1_048_576);
    expect(getAttachmentMaxBytes(env(String(max * 4)))).toBe(max);
    expect(getAttachmentMaxBytes(env("-5"))).toBe(max);
    expect(getAttachmentMaxBytes(env("abc"))).toBe(max);
  });

  it("content-disposition keeps an ASCII fallback and encodes UTF-8", () => {
    const header = contentDisposition("attachment", '保养"手册\\.pdf');

    expect(header).toMatch(
      /^attachment; filename="[\x20-\x7e]+"; filename\*=UTF-8''/,
    );
    expect(header).not.toMatch(/filename="[^"]*["\\][^"]*";/);
    expect(header).toContain(encodeURIComponent('保养"手册\\.pdf'));
  });

  it("formats sizes", () => {
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(2048)).toBe("2.0 KB");
    expect(formatFileSize(5 * 1024 * 1024)).toBe("5.0 MB");
  });
});

describe("M4 chunking", () => {
  it("normalizes line endings, NULs and trailing spaces", () => {
    expect(normalizeExtractedText("a  \r\nb\u0000\rc\t\n")).toBe("a\nb\nc\n");
  });

  it("keeps page numbers and character offsets", () => {
    const pages = [
      { pageNumber: 1, text: "第一段：机油。\n\n第二段：机滤。" },
      { pageNumber: 2, text: "制动液每 24 个月更换。" },
    ];
    const chunks = chunkPages(pages, { markdown: false });

    expect(chunks.map((chunk) => chunk.pageNumber)).toEqual([1, 2]);
    expect(chunks.map((chunk) => chunk.ordinal)).toEqual([0, 1]);

    for (const chunk of chunks) {
      const page = pages.find((item) => item.pageNumber === chunk.pageNumber);
      expect(page?.text.slice(chunk.charStart, chunk.charEnd).trim()).toBe(
        chunk.text,
      );
    }
  });

  it("uses Markdown headings as section titles", () => {
    const chunks = chunkPlainText(
      "# 发动机\n\n机油每 1 万公里。\n\n## 制动\n\n制动液每 2 年。",
      true,
    );

    expect(chunks.map((chunk) => chunk.sectionTitle)).toEqual([
      "发动机",
      "制动",
    ]);
    expect(chunks[1]?.text).toContain("制动液每 2 年");
    expect(chunks.every((chunk) => chunk.pageNumber === null)).toBe(true);
  });

  it("splits long text into bounded chunks without losing content", () => {
    const sentence = "检查轮胎气压并按标准值调整。";
    const text = sentence.repeat(400);
    const chunks = chunkPlainText(text, false);

    expect(chunks.length).toBeGreaterThan(3);
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(MAX_CHUNK_CHARS);
    }
    expect(chunks.map((chunk) => chunk.text).join("")).toBe(text);
  });

  it("produces nothing for empty text", () => {
    expect(chunkPlainText("\n\n  \n", false)).toEqual([]);
  });
});

describe("M4 PDF extraction (worker thread)", () => {
  const good = path.join(scratch, "good.pdf");
  const bad = path.join(scratch, "bad.pdf");
  writeFileSync(
    good,
    buildPdf(["发动机机油\n每10000公里更换", "制动液\n每24个月更换"]),
  );
  writeFileSync(bad, "%PDF-1.7\nnot really a pdf");

  it("extracts CJK text page by page", async () => {
    const pages = await extractPdfText(good);

    expect(pages.map((page) => page.pageNumber)).toEqual([1, 2]);
    expect(pages[0]?.text).toContain("发动机机油");
    expect(pages[0]?.text).toContain("每10000公里更换");
    expect(pages[1]?.text).toContain("制动液");
  }, 30_000);

  it("rejects corrupt files, too many pages, and timeouts", async () => {
    await expect(extractPdfText(bad)).rejects.toMatchObject({
      code: "PDF_INVALID",
    });
    await expect(extractPdfText(good, { maxPages: 1 })).rejects.toMatchObject({
      code: "PDF_TOO_MANY_PAGES",
    });
    await expect(extractPdfText(good, { maxChars: 5 })).rejects.toMatchObject({
      code: "PDF_TOO_MUCH_TEXT",
    });
    await expect(extractPdfText(good, { timeoutMs: 1 })).rejects.toBeInstanceOf(
      PdfExtractionError,
    );
  }, 60_000);
});

describe("M4 search helpers", () => {
  it("strips boolean operators so input cannot change the query", () => {
    expect(buildSearchTerms('机油 +"-制动液" (a) ~b* @c \\')).toEqual([
      "机油",
      "制动液",
    ]);
    expect(toBooleanExpression(["机油", "制动液"])).toBe('+"机油" +"制动液"');
  });

  it("ignores single characters and caps terms", () => {
    expect(buildSearchTerms("油 a")).toEqual([]);
    expect(
      buildSearchTerms(
        Array.from({ length: 12 }, (_, index) => `词${index}`).join(" "),
      ),
    ).toHaveLength(8);
    expect(buildSearchTerms("机油 机油")).toEqual(["机油"]);
  });

  it("builds a snippet around the first hit", () => {
    const text = `${"前文".repeat(60)}发动机机油每一万公里更换${"后文".repeat(80)}`;
    const snippet = buildSnippet(text, ["机油"]);

    expect(snippet.startsWith("…")).toBe(true);
    expect(snippet.endsWith("…")).toBe(true);
    expect(snippet).toContain("发动机机油");
    expect(snippet.length).toBeLessThanOrEqual(170);
  });

  it("caps the query length", () => {
    expect(MAX_SEARCH_QUERY_CHARS).toBe(100);
  });
});

describe("M4 validation", () => {
  const meta = {
    title: "车主手册",
    category: "OWNER_MANUAL",
    trustLevel: "OFFICIAL",
    region: null,
    applicability: null,
    officialUrl: null,
    notes: null,
  };
  const version = {
    versionLabel: null,
    publishedOn: null,
    retrievedOn: null,
    confirmedOn: null,
  };

  it("a version needs exactly one of attachment or text", () => {
    const id = "c".repeat(25);

    expect(
      createDocumentSchema.safeParse({
        meta,
        version: { ...version, attachmentId: id, text: null },
      }).success,
    ).toBe(true);
    expect(
      createDocumentSchema.safeParse({
        meta,
        version: { ...version, attachmentId: null, text: "机油" },
      }).success,
    ).toBe(true);
    expect(
      createDocumentSchema.safeParse({
        meta,
        version: { ...version, attachmentId: id, text: "机油" },
      }).success,
    ).toBe(false);
    expect(
      createDocumentSchema.safeParse({
        meta,
        version: { ...version, attachmentId: null, text: "  " },
      }).success,
    ).toBe(false);
  });

  it("official URLs must be http(s) without credentials", () => {
    const check = (officialUrl: string) =>
      documentMetaSchema.safeParse({ ...meta, officialUrl }).success;

    expect(check("https://example.com/manual")).toBe(true);
    expect(check("javascript:alert(1)")).toBe(false);
    expect(check("file:///etc/passwd")).toBe(false);
    expect(check("https://user:pass@example.com/")).toBe(false);
  });

  it("a rule draft needs at least one interval or a condition", () => {
    const base = {
      itemName: "机油",
      action: "REPLACE",
      firstIntervalKm: null,
      firstIntervalMonths: null,
      intervalKm: null,
      intervalMonths: null,
      condition: null,
      notes: null,
    };

    expect(ruleDraftFieldsSchema.safeParse(base).success).toBe(false);
    expect(
      ruleDraftFieldsSchema.safeParse({ ...base, intervalKm: 10_000 }).success,
    ).toBe(true);
    expect(
      ruleDraftFieldsSchema.safeParse({ ...base, condition: "恶劣路况" })
        .success,
    ).toBe(true);
    expect(
      ruleDraftFieldsSchema.safeParse({ ...base, intervalKm: 0 }).success,
    ).toBe(false);
    expect(
      ruleDraftFieldsSchema.safeParse({ ...base, intervalMonths: 1.5 }).success,
    ).toBe(false);
    expect(
      ruleDraftFieldsSchema.safeParse({ ...base, action: "DELETE" }).success,
    ).toBe(false);
    expect(
      createRuleDraftSchema.safeParse({
        fields: { ...base, intervalKm: 1 },
        documentVersionId: null,
      }).success,
    ).toBe(true);
    expect(
      updateRuleDraftSchema.safeParse({
        action: "review",
        decision: "MAYBE",
        note: null,
      }).success,
    ).toBe(false);
  });

  it("AI extraction accepts 1 to 20 chunks", () => {
    const id = "c".repeat(25);

    expect(aiExtractionRequestSchema.safeParse({ chunkIds: [] }).success).toBe(
      false,
    );
    expect(
      aiExtractionRequestSchema.safeParse({ chunkIds: [id] }).success,
    ).toBe(true);
    expect(
      aiExtractionRequestSchema.safeParse({ chunkIds: Array(21).fill(id) })
        .success,
    ).toBe(false);
  });
});

describe("M4 AI extraction output is untrusted", () => {
  const chunks = [
    {
      id: "chunk-1",
      pageNumber: 3,
      text: "发动机机油：每 10000 公里或 12 个月更换，以先到者为准。",
    },
    { id: "chunk-2", pageNumber: 4, text: "制动液：每 24 个月更换。" },
  ];

  it("keeps valid items, drops invalid ones, and verifies quotes", () => {
    const output = JSON.stringify({
      items: [
        {
          itemName: "机油",
          action: "REPLACE",
          intervalKm: 10000,
          intervalMonths: 12,
          sourceChunk: 1,
          quote: "每 10000 公里或 12 个月更换",
        },
        {
          itemName: "制动液",
          action: "REPLACE",
          intervalMonths: 24,
          sourceChunk: 2,
          quote: "编造的原文",
        },
        {
          itemName: "越界",
          action: "REPLACE",
          intervalKm: 5000,
          sourceChunk: 3,
        },
        {
          itemName: "零号",
          action: "REPLACE",
          intervalKm: 5000,
          sourceChunk: 0,
        },
        {
          itemName: "未知动作",
          action: "DELETE_ALL",
          intervalKm: 5000,
          sourceChunk: 1,
        },
        { itemName: "无周期", action: "INSPECT", sourceChunk: 1 },
        { itemName: "负数", action: "INSPECT", intervalKm: -1, sourceChunk: 1 },
      ],
    });
    const { valid, dropped } = interpretExtractionOutput(output, chunks);

    expect(valid.map((entry) => entry.fields.itemName)).toEqual([
      "机油",
      "制动液",
    ]);
    expect(dropped).toBe(5);
    expect(valid[0]?.chunk.id).toBe("chunk-1");
    expect(valid[0]?.quote).toBe("每 10000 公里或 12 个月更换");
    expect(valid[1]?.chunk.id).toBe("chunk-2");
    expect(valid[1]?.quote).toBeNull();
  });

  it("accepts a fenced JSON reply", () => {
    const output =
      '```json\n{"items":[{"itemName":"机油","action":"REPLACE","intervalKm":10000,"sourceChunk":1}]}\n```';

    expect(interpretExtractionOutput(output, chunks).valid).toHaveLength(1);
  });

  it("rejects replies that are not the agreed shape", () => {
    for (const output of [
      "不是 JSON",
      '{"items": "x"}',
      '[{"itemName":"机油"}]',
      "",
    ]) {
      expect(() => interpretExtractionOutput(output, chunks), output).toThrow(
        KnowledgeError,
      );
    }
  });
});

describe("M4 official discovery", () => {
  it("every provider is unavailable with a reason", () => {
    const status = getDocumentDiscoveryStatus();

    expect(status.length).toBeGreaterThan(0);
    for (const provider of status) {
      expect(provider.available).toBe(false);
      expect(provider.reason.length).toBeGreaterThan(5);
    }
  });

  it("the knowledge code never fetches external URLs", () => {
    for (const file of listFiles(
      path.resolve(process.cwd(), "src/server/knowledge"),
    )) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(
        /\bfetch\(|node:https?|undici/,
      );
    }
  });
});

describe("M4 schema and migration", () => {
  const migration = readSource(
    "prisma/migrations/20261212230000_knowledge_base/migration.sql",
  );

  it("leaves every earlier migration untouched, including M3", () => {
    const expected: Record<string, string> = {
      "20260729094500_auth_core":
        "9e4e8a1410b4584ad51c516fa0c62cbbef93c50a68406df2c187a0e65852f5de",
      "20260729230000_add_user_management_audit_actions":
        "57e5b4a84e879ac2bc8459ce4198619550fc74112db82da0989b7a954d343f27",
      "20260730013000_vehicle_2a":
        "8ce9e37f2dea7d4075b0a439032cafb43c1d0338884d76a7fb8c2b3a295eac40",
      "20260730120000_vehicle_2b_energy_records":
        "adaacaa2e7098871b252c4b88cbaaa397c6bae3b837cb9001ef4a06b7119125e",
      "20260730195000_vehicle_2b1_optional_fuel_fields":
        "94df64027a5a08d6d4792fb6506ce2d4fb205100645ae607e0a3a0d9c8fd28f1",
      "20260730223000_vehicle_2c_service_records":
        "99953d6927324ec0e995f773ee95c00eda419435cabbc23e9fa09e8eb80411a2",
      "20260805143600_vehicle_2d_service_items":
        "dd8064b4e17a203c9f05935bb102053072deedf28e1d1d2077106a059ef4d92f",
      "20261212090000_vehicle_m2_specs_observations":
        "987a87526e982e1e2027119bc0728bad42b4fe44b338c69ec943d1fa28b00805",
      "20261212150000_ai_foundation":
        "77586c370b9258c1f1b44ef3892fa097528b17d8c2bb2cd8c7f51713f7809f5c",
    };

    for (const [name, hash] of Object.entries(expected)) {
      const content = readSource(`prisma/migrations/${name}/migration.sql`);
      expect(createHash("sha256").update(content).digest("hex"), name).toBe(
        hash,
      );
    }
  });

  it("appends seven knowledge audit actions after the existing 28", () => {
    const actions = /MODIFY `action` ENUM\(([^)]*)\)/
      .exec(migration)?.[1]
      ?.split(",")
      .map((value) => value.trim().replaceAll("'", ""));

    expect(actions).toHaveLength(35);
    expect(actions?.slice(24, 28)).toEqual([
      "AI_SETTINGS_CHANGED",
      "AI_PROVIDER_CHANGED",
      "AI_MODEL_CHANGED",
      "AI_ROUTE_CHANGED",
    ]);
    expect(actions?.slice(28)).toEqual([
      "ATTACHMENT_UPLOADED",
      "ATTACHMENT_DOWNLOADED",
      "ATTACHMENT_ARCHIVED",
      "DOCUMENT_CHANGED",
      "DOCUMENT_VERSION_ADDED",
      "RULE_DRAFT_CHANGED",
      "RULE_DRAFT_REVIEWED",
    ]);
  });

  it("only creates tables and triggers, all InnoDB, with an ngram index", () => {
    expect(migration).not.toMatch(
      /DROP |ALTER TABLE `(?!AuditLog`|Attachment`|Document|RuleDraft`|SourceReference`)/,
    );
    expect(migration.match(/CREATE TABLE/g)).toHaveLength(6);
    expect(migration.match(/ENGINE=InnoDB/g)).toHaveLength(6);
    expect(migration).toMatch(
      /FULLTEXT INDEX `DocumentChunk_text_idx`\(`text`\) WITH PARSER ngram/,
    );
  });

  it("guards stored records with triggers", () => {
    const triggers = [...migration.matchAll(/CREATE TRIGGER `(\w+)`/g)].map(
      (match) => match[1],
    );

    expect(triggers.sort()).toEqual(
      [
        "Attachment_guard_update",
        "Attachment_prevent_delete",
        "DocumentChunk_prevent_delete",
        "DocumentChunk_prevent_update",
        "DocumentVersion_guard_update",
        "DocumentVersion_prevent_delete",
        "Document_guard_update",
        "Document_prevent_delete",
        "RuleDraft_guard_update",
        "RuleDraft_prevent_delete",
        "SourceReference_prevent_delete",
        "SourceReference_prevent_update",
      ].sort(),
    );
    expect(migration).toContain("IF OLD.`status` <> 'PENDING_REVIEW'");
    expect(migration).toContain("IF OLD.`parseStatus` = 'PARSED'");
  });
});

describe("M4 structure and isolation", () => {
  it("core modules do not depend on the knowledge base", () => {
    const roots = [
      "src/server/auth",
      "src/server/db",
      "src/server/vehicles",
      "src/server/energy",
      "src/server/service-records",
      "src/server/vehicle-specs",
      "src/server/vehicle-observations",
      "src/server/ai",
    ];

    for (const root of roots) {
      const full = path.resolve(process.cwd(), root);

      if (!statSync(full, { throwIfNoEntry: false })) {
        continue;
      }

      for (const file of listFiles(full)) {
        expect(readFileSync(file, "utf8"), file).not.toMatch(
          /@\/server\/knowledge\//,
        );
      }
    }
  });

  it("every knowledge route goes through the shared wrapper", () => {
    const routes = [
      "src/app/api/vehicles/[vehicleId]/attachments/route.ts",
      "src/app/api/attachments/[attachmentId]/route.ts",
      "src/app/api/admin/attachments/[attachmentId]/route.ts",
      "src/app/api/admin/vehicles/[vehicleId]/documents/route.ts",
      "src/app/api/admin/documents/[documentId]/route.ts",
      "src/app/api/admin/documents/[documentId]/versions/route.ts",
      "src/app/api/admin/document-versions/[versionId]/parse/route.ts",
      "src/app/api/admin/document-versions/[versionId]/extract/route.ts",
      "src/app/api/admin/vehicles/[vehicleId]/rule-drafts/route.ts",
      "src/app/api/admin/rule-drafts/[draftId]/route.ts",
    ];

    for (const route of routes) {
      const source = readSource(route);
      expect(source, route).toContain("withKnowledgeRoute");
      expect(source, route).not.toMatch(/console\.(log|info|debug)/);
      expect(source, route).toMatch(/adminOnly: (true|false)/);
    }

    for (const route of routes.filter((item) => item.includes("/api/admin/"))) {
      expect(readSource(route), route).toContain("adminOnly: true");
    }

    const http = readSource("src/server/knowledge/knowledge-http.ts");
    expect(http).toContain("isTrustedRequestOrigin(request)");
    expect(http).toContain("await requireUser()");
    expect(http).toContain("PasswordChangeRequiredError");
  });

  it("downloads are private, unsniffed and sandboxed", () => {
    const route = readSource("src/app/api/attachments/[attachmentId]/route.ts");

    expect(route).toContain('"Cache-Control": "private, no-store"');
    expect(route).toContain('"X-Content-Type-Options": "nosniff"');
    expect(route).toContain("sandbox; default-src 'none'");
    expect(route).toContain("recordAttachmentDownload");
    expect(route).toContain('"text/plain; charset=utf-8"');
  });

  it("pages return 404 for vehicles the user cannot see", () => {
    for (const page of [
      "src/app/dashboard/vehicles/[vehicleId]/documents/page.tsx",
      "src/app/dashboard/vehicles/[vehicleId]/documents/[documentId]/page.tsx",
    ]) {
      const source = readSource(page);
      expect(source, page).toContain("notFound()");
      expect(source, page).toContain("requireDashboardUser");
    }
  });

  it("document text and model output are rendered as text, never HTML", () => {
    for (const file of listFiles(
      path.resolve(process.cwd(), "src/components/knowledge"),
    )) {
      expect(readFileSync(file, "utf8"), file).not.toContain(
        "dangerouslySetInnerHTML",
      );
    }
  });

  it("pdfjs is only loaded at runtime inside the worker", () => {
    const sources = listFiles(path.resolve(process.cwd(), "src")).filter(
      (file) => !file.includes(`${path.sep}test${path.sep}`),
    );

    for (const file of sources) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(
        /from "pdfjs-dist|import\("pdfjs-dist/,
      );
    }
  });

  it("documents the attachment size variable without a value", () => {
    expect(readSource(".env.example")).toMatch(/^ATTACHMENT_MAX_BYTES=$/m);
  });
});
