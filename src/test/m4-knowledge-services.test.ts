import {
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
  mkdirSync,
  utimesSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * In-memory stand-in for the Prisma calls made by the attachment upload and
 * reconcile services, with real files in a temp directory. Synthetic data.
 */
type Row = Record<string, unknown>;

type FakeDb = {
  users: Row[];
  sessions: Row[];
  vehicles: Row[];
  access: Row[];
  attachments: Row[];
  audit: Row[];
  failAudit: boolean;
  seq: number;
};

let db: FakeDb;

type Where = Row & {
  id?: string | { in: string[] };
  status?: unknown;
  createdAt?: { lt: Date };
};

function matches(row: Row, where: Where = {}): boolean {
  return Object.entries(where).every(([key, condition]) => {
    if (key === "accessGrants") {
      const userId = (condition as { some: { userId: string } }).some.userId;
      return db.access.some(
        (grant) => grant.vehicleId === row.id && grant.userId === userId,
      );
    }

    if (
      condition &&
      typeof condition === "object" &&
      !(condition instanceof Date)
    ) {
      const { in: oneOf, lt } = condition as { in?: unknown[]; lt?: Date };
      if (oneOf) return oneOf.includes(row[key]);
      if (lt) return (row[key] as Date) < lt;
    }

    return row[key] === condition;
  });
}

function table(rows: () => Row[]) {
  return {
    findUnique: async ({ where }: { where: Where }) =>
      rows().find((row) =>
        "vehicleId_userId" in where
          ? matches(row, where.vehicleId_userId as Where)
          : matches(row, where),
      ) ?? null,
    findFirst: async ({ where }: { where: Where }) =>
      rows().find((row) => matches(row, where)) ?? null,
    findMany: async ({ where }: { where: Where }) =>
      rows().filter((row) => matches(row, where)),
  };
}

function createClient() {
  const client: Row = {
    $queryRaw: async () => [],
    $executeRaw: async () => 0,
    user: table(() => db.users),
    session: table(() => db.sessions),
    vehicle: table(() => db.vehicles),
    vehicleAccess: table(() => db.access),
    attachment: {
      ...table(() => db.attachments),
      create: async ({ data }: { data: Row }) => {
        const row = {
          id: `att${++db.seq}`,
          status: "PENDING",
          createdAt: new Date(),
          ...data,
        };
        db.attachments.push(row);
        return { id: row.id };
      },
      update: async ({ where, data }: { where: Where; data: Row }) => {
        const row = db.attachments.find((item) => item.id === where.id);
        if (!row) throw new Error("missing");
        Object.assign(row, data);
        return row;
      },
      updateMany: async ({ where, data }: { where: Where; data: Row }) => {
        const rows = db.attachments.filter((row) => matches(row, where));
        rows.forEach((row) => Object.assign(row, data));
        return { count: rows.length };
      },
    },
    auditLog: {
      create: async ({ data }: { data: Row }) => {
        if (db.failAudit) throw new Error("audit unavailable");
        db.audit.push(data);
        return data;
      },
    },
  };

  client.$transaction = async (fn: (tx: Row) => Promise<unknown>) => fn(client);
  return client;
}

vi.mock("@/server/db/prisma", () => ({
  getPrismaClient: () => createClient(),
}));

const { uploadAttachment } =
  await import("@/server/knowledge/attachment-management");
const { reconcileAttachments, STALE_PENDING_MS } =
  await import("@/server/knowledge/attachment-reconcile");
const { storagePathFor } = await import("@/server/knowledge/attachment-files");

const root = mkdtempSync(path.join(tmpdir(), "fcg-m4-services-"));
let dirs: { privateDir: string; tempDir: string };

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

const future = new Date(Date.now() + 3_600_000);
const admin = {
  userId: "admin",
  sessionId: "s-admin",
  ipAddress: null,
  userAgent: null,
};
const member = {
  userId: "member",
  sessionId: "s-member",
  ipAddress: null,
  userAgent: null,
};
const outsider = {
  userId: "outsider",
  sessionId: "s-outsider",
  ipAddress: null,
  userAgent: null,
};

beforeEach(() => {
  const base = mkdtempSync(path.join(root, "case-"));
  dirs = {
    privateDir: path.join(base, "private"),
    tempDir: path.join(base, "temp"),
  };
  const user = (id: string, role: string) => ({
    id,
    role,
    status: "ACTIVE",
    mustChangePassword: false,
  });
  const session = (id: string, userId: string) => ({
    id,
    userId,
    revokedAt: null,
    expiresAt: future,
  });

  db = {
    users: [
      user("admin", "SUPER_ADMIN"),
      user("member", "MEMBER"),
      user("outsider", "MEMBER"),
    ],
    sessions: [
      session("s-admin", "admin"),
      session("s-member", "member"),
      session("s-outsider", "outsider"),
    ],
    vehicles: [
      { id: "car", name: "测试车", status: "ACTIVE" },
      { id: "old", name: "旧车", status: "ARCHIVED" },
    ],
    access: [
      { id: "g1", vehicleId: "car", userId: "member" },
      { id: "g2", vehicleId: "old", userId: "member" },
    ],
    attachments: [],
    audit: [],
    failAudit: false,
    seq: 0,
  };
});

async function* body(...parts: Array<string | Buffer>) {
  for (const part of parts) {
    yield typeof part === "string" ? Buffer.from(part) : part;
  }
}

function listAll(directory: string): string[] {
  try {
    return readdirSync(directory, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

describe("M4 upload service", () => {
  it("stores a member's upload privately, activates it and audits it", async () => {
    const result = await uploadAttachment(
      member,
      "car",
      { fileName: "../保养手册.pdf", body: body("%PDF-1.7\n", "content") },
      { dirs },
    );
    const row = db.attachments[0]!;
    const stored = storagePathFor(dirs.privateDir, row.storageKey as string);

    expect(result.mimeType).toBe("application/pdf");
    expect(row).toMatchObject({
      status: "ACTIVE",
      originalName: "保养手册.pdf",
      sizeBytes: 16,
    });
    expect(row.storageKey).toMatch(/^[0-9a-f]{32}$/);
    expect(statSync(stored).mode & 0o777).toBe(0o600);
    expect(listAll(dirs.tempDir)).toEqual([]);
    expect(db.audit).toHaveLength(1);
    expect(db.audit[0]).toMatchObject({
      action: "ATTACHMENT_UPLOADED",
      targetId: row.id,
    });
    expect(JSON.stringify(db.audit[0])).not.toContain("保养手册");
  });

  it("refuses users without vehicle access before writing anything", async () => {
    await expect(
      uploadAttachment(
        outsider,
        "car",
        { fileName: "a.pdf", body: body("%PDF-1.7") },
        { dirs },
      ),
    ).rejects.toMatchObject({ code: "VEHICLE_NOT_FOUND" });
    expect(listAll(dirs.tempDir)).toEqual([]);
    expect(db.attachments).toEqual([]);
  });

  it("rejects a spoofed type and leaves no file or row", async () => {
    await expect(
      uploadAttachment(
        admin,
        "car",
        {
          fileName: "manual.pdf",
          body: body(Buffer.from([0x4d, 0x5a, 0x90, 0, 3, 0])),
        },
        { dirs },
      ),
    ).rejects.toMatchObject({ code: "UNSUPPORTED_TYPE" });
    expect(listAll(dirs.tempDir)).toEqual([]);
    expect(listAll(dirs.privateDir)).toEqual([]);
    expect(db.attachments).toEqual([]);
  });

  it("rejects oversize uploads", async () => {
    await expect(
      uploadAttachment(
        admin,
        "car",
        { fileName: "a.txt", body: body("1234", "5678") },
        { dirs, maxBytes: 5 },
      ),
    ).rejects.toMatchObject({ code: "TOO_LARGE" });
    expect(listAll(dirs.tempDir)).toEqual([]);
  });

  it("archived vehicles are read-only", async () => {
    await expect(
      uploadAttachment(
        member,
        "old",
        { fileName: "a.txt", body: body("机油") },
        { dirs },
      ),
    ).rejects.toMatchObject({ code: "VEHICLE_ARCHIVED" });
    expect(listAll(dirs.tempDir)).toEqual([]);
  });

  it("compensates when activation fails: file removed, row marked FAILED", async () => {
    db.failAudit = true;

    await expect(
      uploadAttachment(
        admin,
        "car",
        { fileName: "a.txt", body: body("机油每一万公里") },
        { dirs },
      ),
    ).rejects.toThrow("audit unavailable");
    expect(db.attachments).toHaveLength(1);
    expect(db.attachments[0]?.status).toBe("FAILED");
    expect(listAll(dirs.privateDir)).toEqual([]);
    expect(listAll(dirs.tempDir)).toEqual([]);
  });
});

describe("M4 reconcile", () => {
  it("reports problems, and with --apply only fails stale rows and cleans temp", async () => {
    await uploadAttachment(
      admin,
      "car",
      { fileName: "ok.txt", body: body("正常文件") },
      { dirs },
    );
    await uploadAttachment(
      admin,
      "car",
      { fileName: "gone.txt", body: body("会被删掉") },
      { dirs },
    );
    const gone = db.attachments[1]!;
    rmSync(storagePathFor(dirs.privateDir, gone.storageKey as string));

    const old = new Date(Date.now() - STALE_PENDING_MS - 60_000);
    db.attachments.push({
      id: "stale",
      status: "PENDING",
      storageKey: "f".repeat(32),
      sha256: "",
      createdAt: old,
    });
    db.attachments.push({
      id: "fresh",
      status: "PENDING",
      storageKey: "e".repeat(32),
      sha256: "",
      createdAt: new Date(),
    });

    mkdirSync(path.join(dirs.privateDir, "zz"), { recursive: true });
    writeFileSync(path.join(dirs.privateDir, "zz", "orphan"), "x");
    const leftover = path.join(dirs.tempDir, "abc.part");
    writeFileSync(leftover, "partial");
    utimesSync(leftover, old, old);
    writeFileSync(path.join(dirs.tempDir, "new.part"), "in progress");

    const report = await reconcileAttachments({
      dirs,
      apply: false,
      verifyHashes: true,
    });

    expect(report.stalePending).toEqual(["stale"]);
    expect(report.missingFiles).toEqual([gone.id]);
    expect(report.hashMismatches).toEqual([]);
    expect(report.orphanStoredFiles).toEqual([path.join("zz", "orphan")]);
    expect(report.leftoverTempFiles).toEqual(["abc.part"]);
    expect(db.attachments.find((row) => row.id === "stale")?.status).toBe(
      "PENDING",
    );

    const applied = await reconcileAttachments({ dirs, apply: true });

    expect(applied.applied).toBe(true);
    expect(db.attachments.find((row) => row.id === "stale")?.status).toBe(
      "FAILED",
    );
    expect(db.attachments.find((row) => row.id === "fresh")?.status).toBe(
      "PENDING",
    );
    expect(listAll(dirs.tempDir)).toEqual(["new.part"]);
    // Orphans in private storage are reported, never deleted.
    expect(listAll(dirs.privateDir)).toContain("orphan");
  });

  it("detects a changed file when verifying hashes", async () => {
    await uploadAttachment(
      admin,
      "car",
      { fileName: "ok.txt", body: body("原始内容") },
      { dirs },
    );
    writeFileSync(
      storagePathFor(dirs.privateDir, db.attachments[0]!.storageKey as string),
      "被改过",
    );

    const report = await reconcileAttachments({
      dirs,
      apply: false,
      verifyHashes: true,
    });

    expect(report.hashMismatches).toEqual([db.attachments[0]!.id]);
  });
});
