"use server";

import { getAdminDb } from "@/lib/firebase/admin";
import { requireAdmin } from "@/lib/auth/session";
import { recentLimitSchema } from "@/lib/validations/action-input";
import { readStats } from "@/lib/firestore/stats";

export async function getDashboardStats(projectId: string) {
    await requireAdmin(projectId);

    try {
        // One document read. No full-collection fallback from a request path:
        // run scripts/reconcile-stats.mjs to seed/repair an existing project.
        return await readStats(getAdminDb(projectId));
    } catch (error) {
        console.error("Error getting dashboard stats:", error instanceof Error ? error.message : "Unknown error");
        throw new Error("Failed to fetch dashboard statistics");
    }
}

export async function getRecentActivity(projectId: string, limit: number = 10) {
    await requireAdmin(projectId);

    try {
        const parsed = recentLimitSchema.parse({ limit });
        const snapshot = await getAdminDb(projectId)
            .collection("Wallpapers")
            .orderBy("createdAt", "desc")
            .limit(parsed.limit)
            .get();

        return snapshot.docs.map((doc) => {
            const data = doc.data();
            return {
                id: doc.id,
                title: data.title || "Untitled",
                createdAt: data.createdAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
                thumbnail_url: data.thumbnail_url || "",
            };
        });
    } catch (error) {
        console.error("Error getting recent activity:", error instanceof Error ? error.message : "Unknown error");
        throw new Error("Failed to fetch recent activity");
    }
}
