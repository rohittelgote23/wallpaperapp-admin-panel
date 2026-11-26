"use server";

import * as admin from "firebase-admin";
import { getAdminDb } from "@/lib/firebase/admin";
import { requireAdmin } from "@/lib/auth/session";
import { Category } from "@/types/category";
import {
    categoryListSchema,
    categoryOrderSchema,
    idSchema,
} from "@/lib/validations/action-input";
import {
    categoryCreateSchema,
    categoryUpdateSchema,
    type CategoryCreateInput,
} from "@/lib/validations/server-entities";
import { decodeCursor, encodeCursor, makeQueryKey } from "@/lib/firestore/cursor";
import { applyStatsChanges } from "@/lib/firestore/stats";
import { buildSearchTokens, getSearchToken } from "@/lib/firestore/search-tokens";

export interface CategoryPage {
    data: Category[];
    total: number;
    nextCursor: string | null;
}

function toCategory(doc: admin.firestore.DocumentSnapshot): Category {
    const data = doc.data() || {};
    return {
        id: doc.id,
        name: data.name || "",
        thumbnail: data.thumbnail || "",
        order: Number(data.order) || 0,
        isActive: data.isActive ?? true,
        isVirtual: data.isVirtual ?? false,
        wallpaperCount: Number(data.wallpaperCount) || 0,
        createdAt: data.createdAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
    };
}

function sanitizeError(error: unknown): string {
    return error instanceof Error ? error.message : "Unknown error";
}

/** Remove a deleted category from every wallpaper that still references it. */
async function removeCategoryFromWallpapers(db: admin.firestore.Firestore, categoryId: string): Promise<void> {
    for (let chunk = 0; chunk < 20; chunk += 1) {
        const snapshot = await db
            .collection("Wallpapers")
            .where("categoryIds", "array-contains", categoryId)
            .limit(250)
            .get();

        if (snapshot.empty) return;

        const batch = db.batch();
        snapshot.docs.forEach((doc) => {
            batch.update(doc.ref, { categoryIds: admin.firestore.FieldValue.arrayRemove(categoryId) });
        });
        await batch.commit();
    }

    throw new Error("Category cleanup exceeded its limit; run it again");
}

export async function getCategories(
    projectId: string,
    page: number = 1,
    limit: number = 15,
    cursor?: string | null,
    search?: string
): Promise<CategoryPage> {
    await requireAdmin(projectId);

    try {
        const parsed = categoryListSchema.parse({ page, limit, cursor, search });
        const token = getSearchToken(parsed.search);

        if (parsed.search && !token) {
            return { data: [], total: 0, nextCursor: null };
        }

        const queryKey = makeQueryKey("categories", { search: token });
        const db = getAdminDb(projectId);

        // Count and list the same subset so docs without `order` cannot make totalPages wrong.
        let baseQuery: admin.firestore.Query = db.collection("Categories").where("order", ">=", 0);
        if (token) {
            baseQuery = baseQuery.where("searchTokens", "array-contains", token);
        }
        const countSnapshot = await baseQuery.count().get();
        const total = countSnapshot.data().count;

        let query = baseQuery
            .orderBy("order", "asc")
            .orderBy(admin.firestore.FieldPath.documentId(), "asc");

        const cursorPath = decodeCursor(cursor, queryKey, "Categories");
        if (cursorPath) {
            const lastDoc = await db.doc(cursorPath).get();
            if (lastDoc.exists) query = query.startAfter(lastDoc);
        }

        const snapshot = await query.limit(parsed.limit).get();
        const data = snapshot.docs.map(toCategory);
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
        console.error("Error getting categories:", sanitizeError(error));
        throw new Error("Failed to fetch categories");
    }
}

export async function getCategory(
    projectId: string,
    categoryId: string
): Promise<Category | null> {
    await requireAdmin(projectId);

    try {
        const id = idSchema.parse(categoryId);
        const doc = await getAdminDb(projectId).collection("Categories").doc(id).get();
        return doc.exists ? toCategory(doc) : null;
    } catch (error) {
        console.error("Error getting category:", sanitizeError(error));
        throw new Error("Failed to fetch category");
    }
}

export async function createCategory(
    projectId: string,
    data: CategoryCreateInput
): Promise<string> {
    await requireAdmin(projectId);

    try {
        const input = categoryCreateSchema.parse(data);
        const db = getAdminDb(projectId);
        const batch = db.batch();

        let ref;
        if (input.id) {
            ref = db.collection("Categories").doc(input.id);
            const existing = await ref.get();
            if (existing.exists) {
                throw new Error("A category with this ID already exists");
            }
        } else {
            ref = db.collection("Categories").doc();
        }

        const categoryData = {
            name: input.name,
            thumbnail: input.thumbnail,
            order: input.order,
            isActive: input.isActive,
            isVirtual: input.isVirtual,
            wallpaperCount: 0,
            searchTokens: buildSearchTokens(input.name),
            createdAt: admin.firestore.Timestamp.now(),
        };

        batch.set(ref, categoryData);
        await applyStatsChanges(db, batch, { totalCategories: 1 });
        await batch.commit();
        return ref.id;
    } catch (error) {
        console.error("Error creating category:", sanitizeError(error));
        throw new Error("Failed to create category");
    }
}

export async function updateCategory(
    projectId: string,
    categoryId: string,
    data: Partial<CategoryCreateInput>
): Promise<void> {
    await requireAdmin(projectId);

    try {
        const id = idSchema.parse(categoryId);
        const input = categoryUpdateSchema.parse(data);
        const db = getAdminDb(projectId);
        const ref = db.collection("Categories").doc(id);
        const doc = await ref.get();
        if (!doc.exists) throw new Error("Category not found");

        const update: Record<string, unknown> = {};
        (["name", "thumbnail", "order", "isActive", "isVirtual"] as const).forEach((field) => {
            if (input[field] !== undefined) update[field] = input[field];
        });
        if (input.name !== undefined) update.searchTokens = buildSearchTokens(input.name);

        if (input.isVirtual !== undefined && input.isVirtual !== Boolean(doc.data()?.isVirtual)) {
            if (input.isVirtual) {
                update.wallpaperCount = 0;
            } else {
                const count = await db
                    .collection("Wallpapers")
                    .where("categoryIds", "array-contains", id)
                    .count()
                    .get();
                update.wallpaperCount = count.data().count;
            }
        }

        await ref.update(update);
    } catch (error) {
        console.error("Error updating category:", sanitizeError(error));
        throw new Error("Failed to update category");
    }
}

export async function deleteCategory(
    projectId: string,
    categoryId: string
): Promise<void> {
    await requireAdmin(projectId);

    try {
        const id = idSchema.parse(categoryId);
        const db = getAdminDb(projectId);
        const ref = db.collection("Categories").doc(id);
        const doc = await ref.get();

        if (!doc.exists) return;

        const batch = db.batch();
        batch.delete(ref);
        await applyStatsChanges(db, batch, { totalCategories: -1 });
        await batch.commit();

        await removeCategoryFromWallpapers(db, id);
    } catch (error) {
        console.error("Error deleting category:", sanitizeError(error));
        throw new Error("Failed to delete category");
    }
}

export async function updateCategoryOrder(
    projectId: string,
    orderedCategoryIds: { id: string; order: number }[]
): Promise<void> {
    await requireAdmin(projectId);

    try {
        const items = categoryOrderSchema.parse(orderedCategoryIds);
        const db = getAdminDb(projectId);
        const batch = db.batch();

        items.forEach(({ id, order }) => {
            batch.update(db.collection("Categories").doc(id), { order });
        });

        await batch.commit();
    } catch (error) {
        console.error("Error updating category order:", sanitizeError(error));
        throw new Error("Failed to update category order");
    }
}
