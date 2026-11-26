import * as admin from "firebase-admin";

export const STATS_DEFAULTS = {
    totalWallpapers: 0,
    totalCategories: 0,
    totalDownloads: 0,
    totalLikes: 0,
    totalViews: 0,
};

/** Apply counter changes while seeding a missing stats doc with every field at once. */
export async function applyStatsChanges(
    db: admin.firestore.Firestore,
    batch: admin.firestore.WriteBatch,
    changes: Record<string, number>
): Promise<void> {
    const ref = db.collection("metadata").doc("stats");
    const snapshot = await ref.get();
    const payload: Record<string, unknown> = snapshot.exists ? {} : { ...STATS_DEFAULTS };

    for (const [field, delta] of Object.entries(changes)) {
        if (!delta) continue;
        payload[field] = admin.firestore.FieldValue.increment(delta);
    }

    batch.set(ref, payload, { merge: true });
}

/** Read stats without ever falling back to a full collection scan. */
export async function readStats(db: admin.firestore.Firestore): Promise<typeof STATS_DEFAULTS> {
    const ref = db.collection("metadata").doc("stats");
    const snapshot = await ref.get();

    if (!snapshot.exists) {
        await ref.set({ ...STATS_DEFAULTS, updatedAt: new Date().toISOString() }, { merge: true });
        return { ...STATS_DEFAULTS };
    }

    const data = snapshot.data() || {};
    return {
        totalWallpapers: Number(data.totalWallpapers) || 0,
        totalCategories: Number(data.totalCategories) || 0,
        totalDownloads: Number(data.totalDownloads) || 0,
        totalLikes: Number(data.totalLikes) || 0,
        totalViews: Number(data.totalViews) || 0,
    };
}

/**
 * Update only real category docs that actually exist. `batch.set` here would
 * create ghost categories containing nothing but a counter.
 */
export async function updateCategoryCounts(
    db: admin.firestore.Firestore,
    batch: admin.firestore.WriteBatch,
    deltas: Map<string, number>
): Promise<void> {
    const entries = [...deltas.entries()].filter(([id, delta]) => id && delta !== 0).slice(0, 450);
    if (entries.length === 0) return;

    const refs = entries.map(([id]) => db.collection("Categories").doc(id));
    const snapshots = await db.getAll(...refs);

    snapshots.forEach((snapshot, index) => {
        const delta = entries[index][1];
        const data = snapshot.data();
        // Virtual categories are computed dynamically and must not inflate counters.
        if (snapshot.exists && !data?.isVirtual) {
            batch.update(refs[index], {
                wallpaperCount: admin.firestore.FieldValue.increment(delta),
            });
        }
    });
}
