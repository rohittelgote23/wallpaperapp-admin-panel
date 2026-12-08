"use server";

import * as admin from "firebase-admin";
import { getAdminDb } from "@/lib/firebase/admin";
import { requireAdmin } from "@/lib/auth/session";
import { AppUser } from "@/types/user";
import { idSchema, userFilterSchema } from "@/lib/validations/action-input";
import { getSearchToken } from "@/lib/firestore/search-tokens";
import { decodeCursor, encodeCursor, makeQueryKey } from "@/lib/firestore/cursor";

export interface UserPage {
    data: AppUser[];
    total: number;
    nextCursor: string | null;
}

function toTimestampString(value: unknown): string | undefined {
    if (!value) return undefined;
    if (
        typeof value === "object" &&
        value !== null &&
        "toDate" in value &&
        typeof (value as { toDate?: unknown }).toDate === "function"
    ) {
        return (value as { toDate: () => Date }).toDate().toISOString();
    }
    return typeof value === "string" ? value : undefined;
}

function toUser(doc: admin.firestore.DocumentSnapshot): AppUser {
    const data = doc.data() || {};
    const subscription = data.subscription;

    return {
        id: doc.id,
        email: data.email || "",
        favorites: Array.isArray(data.favorites) ? data.favorites : [],
        role: data.role,
        displayName: data.displayName,
        photoURL: data.photoURL,
        createdAt: toTimestampString(data.createdAt),
        lastLogin: toTimestampString(data.lastLogin),
        subscription: subscription
            ? {
                  isPremium: Boolean(subscription.isPremium),
                  activeEntitlement: subscription.activeEntitlement || null,
                  lastUpdated: toTimestampString(subscription.lastUpdated) || null,
              }
            : undefined,
    };
}

function sanitizeError(error: unknown): string {
    return error instanceof Error ? error.message : "Unknown error";
}

export async function getUsers(
    projectId: string,
    page: number = 1,
    limit: number = 15,
    search?: string,
    cursor?: string | null
): Promise<UserPage> {
    await requireAdmin(projectId);

    try {
        const parsed = userFilterSchema.parse({ page, limit, search, cursor });
        const token = getSearchToken(parsed.search);

        if (parsed.search && !token) {
            return { data: [], total: 0, nextCursor: null };
        }

        const queryKey = makeQueryKey("users", { search: token });
        const db = getAdminDb(projectId);
        let baseQuery: admin.firestore.Query = db.collection("users");

        if (token) {
            baseQuery = baseQuery.where("searchTokens", "array-contains", token);
        }

        const countSnapshot = await baseQuery.count().get();
        const total = countSnapshot.data().count;

        // Ascending __name__ uses Firestore's default single-field index across projects.
        let query = baseQuery.orderBy(admin.firestore.FieldPath.documentId(), "asc");
        const cursorPath = decodeCursor(cursor, queryKey, "users");
        if (cursorPath) {
            const lastDoc = await db.doc(cursorPath).get();
            if (lastDoc.exists) query = query.startAfter(lastDoc);
        }

        const snapshot = await query.limit(parsed.limit).get();
        const data = snapshot.docs.map(toUser);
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
        console.error("Error getting users:", sanitizeError(error));
        throw new Error("Failed to fetch users");
    }
}

export async function getUser(
    projectId: string,
    userId: string
): Promise<AppUser | null> {
    await requireAdmin(projectId);

    try {
        const id = idSchema.parse(userId);
        const doc = await getAdminDb(projectId).collection("users").doc(id).get();
        return doc.exists ? toUser(doc) : null;
    } catch (error) {
        console.error("Error getting user:", sanitizeError(error));
        throw new Error("Failed to fetch user");
    }
}
