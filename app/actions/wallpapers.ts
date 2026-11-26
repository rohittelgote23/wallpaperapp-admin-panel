"use server";

import * as admin from "firebase-admin";
import { getAdminDb } from "@/lib/firebase/admin";
import { requireAdmin } from "@/lib/auth/session";
import { Wallpaper } from "@/types/wallpaper";
import {
    idSchema,
    idsSchema,
    wallpaperFilterSchema,
} from "@/lib/validations/action-input";
import {
    wallpaperWriteSchema,
    wallpaperUpdateSchema,
    type WallpaperWriteInput,
} from "@/lib/validations/server-entities";
import { buildSearchTokens, getSearchToken } from "@/lib/firestore/search-tokens";
import { decodeCursor, encodeCursor, makeQueryKey } from "@/lib/firestore/cursor";
import { applyStatsChanges, updateCategoryCounts } from "@/lib/firestore/stats";

export interface WallpaperPage {
    data: Wallpaper[];
    total: number;
    nextCursor: string | null;
}

function toWallpaper(doc: admin.firestore.DocumentSnapshot): Wallpaper {
    const data = doc.data() || {};
    return {
        id: doc.id,
        title: data.title || "",
        categoryIds: Array.isArray(data.categoryIds) ? data.categoryIds : [],
        thumbnail_url: data.thumbnail_url || "",
        full_url: data.full_url || "",
        color_palette: Array.isArray(data.color_palette) ? data.color_palette : [],
        isActive: data.isActive ?? true,
        isPremium: data.isPremium ?? false,
        downloads: Number(data.downloads) || 0,
        likes: Number(data.likes) || 0,
        views: Number(data.views) || 0,
        createdAt: data.createdAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
        tags: Array.isArray(data.tags) ? data.tags : [],
        info: data.info || "",
    };
}

function wallpaperDocumentData(input: WallpaperWriteInput) {
    return {
        title: input.title,
        categoryIds: input.categoryIds,
        thumbnail_url: input.thumbnail_url,
        full_url: input.full_url,
        color_palette: input.color_palette,
        isActive: input.isActive,
        isPremium: input.isPremium,
        tags: input.tags,
        info: input.info,
        searchTokens: buildSearchTokens(input.title, ...input.tags),
    };
}

function sanitizeError(error: unknown): string {
    return error instanceof Error ? error.message : "Unknown error";
}

export async function getWallpapers(
    projectId: string,
    filters?: {
        search?: string;
        categoryId?: string;
        isActive?: boolean;
        page?: number;
        limit?: number;
        cursor?: string | null;
    }
): Promise<WallpaperPage> {
    await requireAdmin(projectId);

    try {
        const parsed = wallpaperFilterSchema.parse(filters ?? {});
        const token = getSearchToken(parsed.search);

        // One-character searches are deliberately ignored: prefix tokens start at 2 chars.
        if (parsed.search && !token) {
            return { data: [], total: 0, nextCursor: null };
        }

        // Firestore permits only one array-contains per query. Search is the more
        // selective filter, so it wins if a caller supplies both filters.
        const categoryId = token ? undefined : parsed.categoryId;

        const queryKey = makeQueryKey("wallpapers", {
            search: token,
            categoryId: categoryId ?? null,
            isActive: parsed.isActive ?? null,
        });

        const db = getAdminDb(projectId);
        let baseQuery: admin.firestore.Query = db.collection("Wallpapers");

        if (categoryId) {
            baseQuery = baseQuery.where("categoryIds", "array-contains", categoryId);
        }
        if (parsed.isActive !== undefined) {
            baseQuery = baseQuery.where("isActive", "==", parsed.isActive);
        }
        if (token) {
            baseQuery = baseQuery.where("searchTokens", "array-contains", token);
        }

        const [countSnapshot] = await Promise.all([baseQuery.count().get()]);
        const total = countSnapshot.data().count;

        let pageQuery = baseQuery
            .orderBy("createdAt", "desc")
            .orderBy(admin.firestore.FieldPath.documentId(), "desc");

        const cursorPath = decodeCursor(parsed.cursor, queryKey, "Wallpapers");
        if (cursorPath) {
            const lastDoc = await db.doc(cursorPath).get();
            if (lastDoc.exists) {
                pageQuery = pageQuery.startAfter(lastDoc);
            }
        }

        const snapshot = await pageQuery.limit(parsed.limit).get();
        const data = snapshot.docs.map(toWallpaper);
        const lastDoc = snapshot.docs[snapshot.docs.length - 1];

        return {
            data,
            total,
            nextCursor:
                lastDoc && snapshot.docs.length === parsed.limit
                    ? encodeCursor(queryKey, lastDoc.ref.path)
                    : null,
        };
    } catch (error) {
        console.error("Error getting wallpapers:", sanitizeError(error));
        throw new Error("Failed to fetch wallpapers");
    }
}

export async function getWallpaper(
    projectId: string,
    wallpaperId: string
): Promise<Wallpaper | null> {
    await requireAdmin(projectId);

    try {
        const id = idSchema.parse(wallpaperId);
        const doc = await getAdminDb(projectId).collection("Wallpapers").doc(id).get();
        return doc.exists ? toWallpaper(doc) : null;
    } catch (error) {
        console.error("Error getting wallpaper:", sanitizeError(error));
        throw new Error("Failed to fetch wallpaper");
    }
}

export async function createWallpaper(
    projectId: string,
    data: WallpaperWriteInput
): Promise<string> {
    await requireAdmin(projectId);

    try {
        const input = wallpaperWriteSchema.parse(data);
        const db = getAdminDb(projectId);
        const batch = db.batch();
        const docRef = db.collection("Wallpapers").doc();

        batch.set(docRef, {
            ...wallpaperDocumentData(input),
            downloads: 0,
            likes: 0,
            views: 0,
            createdAt: admin.firestore.Timestamp.now(),
        });

        await applyStatsChanges(db, batch, { totalWallpapers: 1 });

        const deltas = new Map(input.categoryIds.map((id) => [id, 1]));
        await updateCategoryCounts(db, batch, deltas);

        await batch.commit();
        return docRef.id;
    } catch (error) {
        console.error("Error creating wallpaper:", sanitizeError(error));
        throw new Error("Failed to create wallpaper");
    }
}

export async function updateWallpaper(
    projectId: string,
    wallpaperId: string,
    data: Partial<WallpaperWriteInput>
): Promise<void> {
    await requireAdmin(projectId);

    try {
        const id = idSchema.parse(wallpaperId);
        const input = wallpaperUpdateSchema.parse(data);
        const db = getAdminDb(projectId);
        const ref = db.collection("Wallpapers").doc(id);
        const doc = await ref.get();

        if (!doc.exists) {
            throw new Error("Wallpaper not found");
        }

        const oldData = doc.data() || {};
        const oldCategoryIds: string[] = Array.isArray(oldData.categoryIds) ? oldData.categoryIds : [];
        const newCategoryIds = input.categoryIds ?? oldCategoryIds;
        const oldTags: string[] = Array.isArray(oldData.tags) ? oldData.tags : [];
        const oldTitle: string = oldData.title || "";

        const batch = db.batch();
        batch.update(ref, {
            ...wallpaperDocumentData({
                title: input.title ?? oldTitle,
                categoryIds: newCategoryIds,
                thumbnail_url: input.thumbnail_url ?? oldData.thumbnail_url ?? "",
                full_url: input.full_url ?? oldData.full_url ?? "",
                color_palette: input.color_palette ?? oldData.color_palette ?? [],
                isActive: input.isActive ?? oldData.isActive ?? true,
                isPremium: input.isPremium ?? oldData.isPremium ?? false,
                tags: input.tags ?? oldTags,
                info: input.info ?? oldData.info ?? "",
            }),
        });

        const deltas = new Map<string, number>();
        oldCategoryIds.forEach((categoryId) => deltas.set(categoryId, (deltas.get(categoryId) ?? 0) - 1));
        newCategoryIds.forEach((categoryId) => deltas.set(categoryId, (deltas.get(categoryId) ?? 0) + 1));
        await updateCategoryCounts(db, batch, deltas);

        await batch.commit();
    } catch (error) {
        console.error("Error updating wallpaper:", sanitizeError(error));
        throw new Error("Failed to update wallpaper");
    }
}

export async function deleteWallpaper(
    projectId: string,
    wallpaperId: string
): Promise<void> {
    await requireAdmin(projectId);

    try {
        const id = idSchema.parse(wallpaperId);
        const db = getAdminDb(projectId);
        const ref = db.collection("Wallpapers").doc(id);
        const doc = await ref.get();

        if (!doc.exists) return;

        const data = doc.data() || {};
        const categoryIds: string[] = Array.isArray(data.categoryIds) ? data.categoryIds : [];
        const batch = db.batch();
        batch.delete(ref);

        await applyStatsChanges(db, batch, {
            totalWallpapers: -1,
            totalDownloads: -(Number(data.downloads) || 0),
            totalLikes: -(Number(data.likes) || 0),
            totalViews: -(Number(data.views) || 0),
        });

        await updateCategoryCounts(
            db,
            batch,
            new Map(categoryIds.map((categoryId) => [categoryId, -1]))
        );

        await batch.commit();
    } catch (error) {
        console.error("Error deleting wallpaper:", sanitizeError(error));
        throw new Error("Failed to delete wallpaper");
    }
}

export async function getWallpapersByIds(
    projectId: string,
    ids: string[]
): Promise<Wallpaper[]> {
    await requireAdmin(projectId);

    try {
        const validated = idsSchema.parse(ids ?? []);
        if (validated.length === 0) return [];

        const db = getAdminDb(projectId);
        const chunks: string[][] = [];
        for (let i = 0; i < validated.length; i += 30) {
            chunks.push(validated.slice(i, i + 30));
        }

        const snapshots = await Promise.all(
            chunks.map((chunk) =>
                db
                    .collection("Wallpapers")
                    .where(admin.firestore.FieldPath.documentId(), "in", chunk)
                    .get()
            )
        );

        return snapshots.flatMap((snapshot) => snapshot.docs.map(toWallpaper));
    } catch (error) {
        console.error("Error getting wallpapers by ids:", sanitizeError(error));
        throw new Error("Failed to fetch wallpapers");
    }
}
