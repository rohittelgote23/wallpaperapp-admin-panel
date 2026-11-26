// Usage: node scripts/reconcile-stats.mjs --projectId=lumiowalls
// Recomputes metadata/stats and Categories.wallpaperCount for one app project.
// Uses the same server-only Admin SDK credentials and env fallback as lib/firebase/admin.ts.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const BATCH_SIZE = 450;
const STATS_DEFAULTS = {
    totalWallpapers: 0,
    totalCategories: 0,
    totalDownloads: 0,
    totalLikes: 0,
    totalViews: 0,
};

/** Minimal .env.local loader. Existing process.env values always win. */
function loadEnvLocal() {
    let contents;
    try {
        contents = readFileSync(resolve(process.cwd(), ".env.local"), "utf8");
    } catch {
        return;
    }

    for (const line of contents.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;

        const match = trimmed.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
        if (!match) continue;

        const [, key, rawValue] = match;
        if (process.env[key] !== undefined) continue;

        let value = rawValue.trim();
        if (
            value.length >= 2 &&
            ((value.startsWith('"') && value.endsWith('"')) ||
                (value.startsWith("'") && value.endsWith("'")))
        ) {
            value = value.slice(1, -1);
        }
        process.env[key] = value;
    }
}

function processKey(key) {
    return key ? key.replace(/\\n/g, "\n") : "";
}

// Mirrors getAdminConfig() in lib/firebase/admin.ts (including fallback order).
function getAdminConfig(projectId) {
    if (projectId === "lumiowalls" || projectId === process.env.NEXT_PUBLIC_LUMIO_FIREBASE_PROJECT_ID) {
        return {
            projectId: process.env.LUMIO_FIREBASE_ADMIN_PROJECT_ID || process.env.FIREBASE_ADMIN_PROJECT_ID || "",
            clientEmail: process.env.LUMIO_FIREBASE_ADMIN_CLIENT_EMAIL || process.env.FIREBASE_ADMIN_CLIENT_EMAIL || "",
            privateKey: processKey(process.env.LUMIO_FIREBASE_ADMIN_PRIVATE_KEY || process.env.FIREBASE_ADMIN_PRIVATE_KEY) || "",
        };
    }

    if (projectId === "dhamma-walls" || projectId === process.env.NEXT_PUBLIC_BHIM_FIREBASE_PROJECT_ID) {
        return {
            projectId: process.env.BHIM_FIREBASE_ADMIN_PROJECT_ID || "",
            clientEmail: process.env.BHIM_FIREBASE_ADMIN_CLIENT_EMAIL || "",
            privateKey: processKey(process.env.BHIM_FIREBASE_ADMIN_PRIVATE_KEY) || "",
        };
    }

    return null;
}

function resolveProjectId(argv) {
    const flag = argv.find((arg) => arg.startsWith("--projectId="));
    if (flag) {
        const value = flag.slice("--projectId=".length).trim();
        if (value) return value;
    }
    // First configured project in lib/config/apps.ts / lib/config/allowed-projects.ts.
    return process.env.NEXT_PUBLIC_LUMIO_FIREBASE_PROJECT_ID || "lumiowalls";
}

function finiteNumber(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
}

async function commitWrites(db, writes) {
    for (let index = 0; index < writes.length; index += BATCH_SIZE) {
        const batch = db.batch();
        for (const write of writes.slice(index, index + BATCH_SIZE)) {
            batch.set(write.ref, write.data, { merge: true });
        }
        await batch.commit();
    }
}

loadEnvLocal();

const projectId = resolveProjectId(process.argv.slice(2));
const config = getAdminConfig(projectId);
if (!config || !config.projectId || !config.clientEmail || !config.privateKey) {
    throw new Error(`Firebase Admin configuration missing for project: ${projectId}`);
}

const appName = `reconcile-stats-${projectId}`;
const app = getApps().find((candidate) => candidate.name === appName) || initializeApp({ credential: cert(config) }, appName);
const db = getFirestore(app);

const [wallpapersSnapshot, categoriesSnapshot] = await Promise.all([
    db.collection("Wallpapers").get(),
    db.collection("Categories").get(),
]);

let totalDownloads = 0;
let totalLikes = 0;
let totalViews = 0;
const countsByCategory = new Map();

for (const doc of wallpapersSnapshot.docs) {
    const data = doc.data() || {};
    totalDownloads += finiteNumber(data.downloads);
    totalLikes += finiteNumber(data.likes);
    totalViews += finiteNumber(data.views);

    const categoryIds = Array.isArray(data.categoryIds) ? data.categoryIds.filter(Boolean) : [];
    for (const categoryId of new Set(categoryIds)) {
        countsByCategory.set(categoryId, (countsByCategory.get(categoryId) || 0) + 1);
    }
}

const writes = [];
for (const doc of categoriesSnapshot.docs) {
    const data = doc.data() || {};
    // Virtual categories are computed dynamically; never write counters to them.
    if (data.isVirtual === true) continue;

    const count = countsByCategory.get(doc.id) || 0;
    if (finiteNumber(data.wallpaperCount) === count) continue;
    writes.push({ ref: doc.ref, data: { wallpaperCount: count } });
}

writes.push({
    ref: db.collection("metadata").doc("stats"),
    data: {
        ...STATS_DEFAULTS,
        totalWallpapers: wallpapersSnapshot.size,
        totalCategories: categoriesSnapshot.size,
        totalDownloads,
        totalLikes,
        totalViews,
        updatedAt: new Date().toISOString(),
    },
});

await commitWrites(db, writes);

console.log(
    `Reconciled ${projectId}: ${wallpapersSnapshot.size} wallpapers, ${categoriesSnapshot.size} categories, ` +
    `${writes.length - 1} category count(s) updated.`
);
