import { Router, type IRouter } from "express";
import { eq, sql } from "drizzle-orm";
import { db, foldersTable, documentsTable } from "@workspace/db";
import {
  CreateFolderBody,
  UpdateFolderParams,
  UpdateFolderBody,
  DeleteFolderParams,
} from "@workspace/api-zod";

const router: IRouter = Router();

router.get("/folders", async (_req, res): Promise<void> => {
  const folders = await db
    .select({
      id: foldersTable.id,
      name: foldersTable.name,
      parentId: foldersTable.parentId,
      createdAt: foldersTable.createdAt,
      documentCount: sql<number>`(
        select count(*) from ${documentsTable}
        where ${documentsTable.folderId} = ${foldersTable.id}
      )::int`,
    })
    .from(foldersTable)
    .orderBy(foldersTable.name);

  res.json(
    folders.map((f) => ({
      id: f.id,
      name: f.name,
      parentId: f.parentId,
      documentCount: f.documentCount ?? 0,
      createdAt: f.createdAt.toISOString(),
    }))
  );
});

router.post("/folders", async (req, res): Promise<void> => {
  const parsed = CreateFolderBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [folder] = await db
    .insert(foldersTable)
    .values({
      name: parsed.data.name,
      parentId: parsed.data.parentId ?? null,
    })
    .returning();

  res.status(201).json({
    id: folder.id,
    name: folder.name,
    parentId: folder.parentId,
    documentCount: 0,
    createdAt: folder.createdAt.toISOString(),
  });
});

router.patch("/folders/:id", async (req, res): Promise<void> => {
  const params = UpdateFolderParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const body = UpdateFolderBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }

  const updateData: Partial<typeof foldersTable.$inferInsert> = {};
  if (body.data.name !== undefined) updateData.name = body.data.name;
  if (body.data.parentId !== undefined) updateData.parentId = body.data.parentId;

  const [folder] = await db
    .update(foldersTable)
    .set(updateData)
    .where(eq(foldersTable.id, params.data.id))
    .returning();

  if (!folder) {
    res.status(404).json({ error: "Folder not found" });
    return;
  }

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(documentsTable)
    .where(eq(documentsTable.folderId, folder.id));

  res.json({
    id: folder.id,
    name: folder.name,
    parentId: folder.parentId,
    documentCount: count ?? 0,
    createdAt: folder.createdAt.toISOString(),
  });
});

router.delete("/folders/:id", async (req, res): Promise<void> => {
  const params = DeleteFolderParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  await db.delete(foldersTable).where(eq(foldersTable.id, params.data.id));
  res.sendStatus(204);
});

export default router;
