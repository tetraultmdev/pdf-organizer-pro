import { Router, type IRouter } from "express";
import { eq, ilike, sql, and, isNull, desc } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { db, documentsTable, foldersTable } from "@workspace/db";
import {
  ListDocumentsQueryParams,
  CreateDocumentBody,
  GetDocumentParams,
  UpdateDocumentParams,
  UpdateDocumentBody,
  DeleteDocumentParams,
  GetDocumentContentParams,
  UpdateDocumentContentParams,
  UpdateDocumentContentBody,
} from "@workspace/api-zod";

const router: IRouter = Router();

function toDocumentResponse(doc: typeof documentsTable.$inferSelect) {
  return {
    id: doc.id,
    name: doc.name,
    folderId: doc.folderId,
    pageCount: doc.pageCount,
    sizeBytes: doc.sizeBytes,
    starred: doc.starred,
    tags: doc.tags ?? [],
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

router.get("/documents", async (req, res): Promise<void> => {
  const parsed = ListDocumentsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { folderId, search, starred } = parsed.data;

  const conditions = [];
  if (folderId !== undefined && folderId !== null) {
    conditions.push(eq(documentsTable.folderId, folderId));
  }
  if (search) {
    conditions.push(ilike(documentsTable.name, `%${search}%`));
  }
  if (starred !== undefined && starred !== null) {
    conditions.push(eq(documentsTable.starred, starred));
  }

  const docs = await db
    .select()
    .from(documentsTable)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(documentsTable.updatedAt));

  res.json(docs.map(toDocumentResponse));
});

router.get("/documents/stats", async (_req, res): Promise<void> => {
  const [docStats] = await db
    .select({
      totalDocuments: sql<number>`count(*)::int`,
      totalSizeBytes: sql<number>`coalesce(sum(${documentsTable.sizeBytes}), 0)::int`,
      totalPages: sql<number>`coalesce(sum(${documentsTable.pageCount}), 0)::int`,
      starredCount: sql<number>`count(*) filter (where ${documentsTable.starred} = true)::int`,
    })
    .from(documentsTable);

  const [folderStats] = await db
    .select({ foldersCount: sql<number>`count(*)::int` })
    .from(foldersTable);

  res.json({
    totalDocuments: docStats?.totalDocuments ?? 0,
    totalSizeBytes: docStats?.totalSizeBytes ?? 0,
    totalPages: docStats?.totalPages ?? 0,
    starredCount: docStats?.starredCount ?? 0,
    foldersCount: folderStats?.foldersCount ?? 0,
  });
});

router.get("/documents/recent", async (_req, res): Promise<void> => {
  const docs = await db
    .select()
    .from(documentsTable)
    .orderBy(desc(documentsTable.updatedAt))
    .limit(10);

  res.json(docs.map(toDocumentResponse));
});

router.post("/documents", async (req, res): Promise<void> => {
  const parsed = CreateDocumentBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { name, folderId, tags, contentBase64 } = parsed.data;

  let finalContentBase64 = contentBase64 ?? null;
  let pageCount = 0;
  let sizeBytes = 0;

  if (finalContentBase64) {
    const pdfBytes = Buffer.from(finalContentBase64, "base64");
    sizeBytes = pdfBytes.length;
    try {
      const pdfDoc = await PDFDocument.load(pdfBytes);
      pageCount = pdfDoc.getPageCount();
    } catch {
      pageCount = 0;
    }
  } else {
    const pdfDoc = await PDFDocument.create();
    pdfDoc.addPage();
    const pdfBytes = await pdfDoc.save();
    finalContentBase64 = Buffer.from(pdfBytes).toString("base64");
    sizeBytes = pdfBytes.length;
    pageCount = 1;
  }

  const [doc] = await db
    .insert(documentsTable)
    .values({
      name,
      folderId: folderId ?? null,
      tags: tags ?? [],
      starred: false,
      pageCount,
      sizeBytes,
      contentBase64: finalContentBase64,
    })
    .returning();

  res.status(201).json(toDocumentResponse(doc));
});

router.get("/documents/:id/content", async (req, res): Promise<void> => {
  const params = GetDocumentContentParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [doc] = await db
    .select()
    .from(documentsTable)
    .where(eq(documentsTable.id, params.data.id));

  if (!doc) {
    res.status(404).json({ error: "Document not found" });
    return;
  }

  res.json({ id: doc.id, contentBase64: doc.contentBase64 ?? "" });
});

router.put("/documents/:id/content", async (req, res): Promise<void> => {
  const params = UpdateDocumentContentParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const body = UpdateDocumentContentBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }

  const pdfBytes = Buffer.from(body.data.contentBase64, "base64");
  const sizeBytes = pdfBytes.length;
  let pageCount = 0;
  try {
    const pdfDoc = await PDFDocument.load(pdfBytes);
    pageCount = pdfDoc.getPageCount();
  } catch {
    pageCount = 0;
  }

  const [doc] = await db
    .update(documentsTable)
    .set({
      contentBase64: body.data.contentBase64,
      sizeBytes,
      pageCount,
      updatedAt: new Date(),
    })
    .where(eq(documentsTable.id, params.data.id))
    .returning();

  if (!doc) {
    res.status(404).json({ error: "Document not found" });
    return;
  }

  res.json(toDocumentResponse(doc));
});

router.get("/documents/:id", async (req, res): Promise<void> => {
  const params = GetDocumentParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [doc] = await db
    .select()
    .from(documentsTable)
    .where(eq(documentsTable.id, params.data.id));

  if (!doc) {
    res.status(404).json({ error: "Document not found" });
    return;
  }

  res.json(toDocumentResponse(doc));
});

router.patch("/documents/:id", async (req, res): Promise<void> => {
  const params = UpdateDocumentParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const body = UpdateDocumentBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }

  const updateData: Partial<typeof documentsTable.$inferInsert> & { updatedAt?: Date } = {
    updatedAt: new Date(),
  };

  if (body.data.name !== undefined) updateData.name = body.data.name;
  if (body.data.folderId !== undefined) updateData.folderId = body.data.folderId;
  if (body.data.starred !== undefined) updateData.starred = body.data.starred;
  if (body.data.tags !== undefined) updateData.tags = body.data.tags;

  const [doc] = await db
    .update(documentsTable)
    .set(updateData)
    .where(eq(documentsTable.id, params.data.id))
    .returning();

  if (!doc) {
    res.status(404).json({ error: "Document not found" });
    return;
  }

  res.json(toDocumentResponse(doc));
});

router.delete("/documents/:id", async (req, res): Promise<void> => {
  const params = DeleteDocumentParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  await db.delete(documentsTable).where(eq(documentsTable.id, params.data.id));
  res.sendStatus(204);
});

export default router;
