// Usage: node scripts/backfill-search-tokens.mjs --projectId=lumiowalls
// Adds lowercase prefix searchTokens to Wallpapers (title + tags), Categories
// (name), and users (email + displayName), writes a createdAt Timestamp to Wallpapers missing one
// (parsing an existing createdAt-like string when possible), and assigns a
// numeric order to Categories missing one. Only changed docs are written.
// Uses the same server-only Admin SDK credentials and env fallback as lib/firebase/admin.ts.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";

const BATCH_SIZE = 450;
const CREATED_AT_KEYS = ["createdAt", "created_at", "created", "date", "timestamp", "uploadedAt"];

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

const MAX_TOKENS = 300;

/** Mirrors normalizeSearchText() in lib/firestore/search-tokens.ts. */
function normalize(value) {
    return String(value ?? "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim()
        .replace(/\s+/g, " ");
}

function addPrefixes(value, tokens) {
    if (value.length < 2) return;
    for (let length = 2; length <= value.length; length += 1) {
        tokens.add(value.slice(0, length));
        if (tokens.size >= MAX_TOKENS) return;
    }
}

/** Prefixes of each normalized word plus prefixes of the normalized full phrase. */
function buildSearchTokens(values) {
    const tokens = new Set();
    for (const value of values) {
        const phrase = normalize(value);
        if (phrase.length < 2) continue;
        addPrefixes(phrase, tokens);
        if (tokens.size >= MAX_TOKENS) break;

        for (const word of phrase.split(" ")) {
            if (word.length < 2) continue;
            for (let length = 2; length <= word.length; length += 1) {
                tokens.add(word.slice(0, length));
                if (tokens.size >= MAX_TOKENS) return [...tokens].sort();
            }
        }
    }
    return [...tokens].sort();
}

function sameTokens(existing, next) {
    return (
        Array.isArray(existing) &&
        existing.length === next.length &&
        existing.every((token, index) => token === next[index])
    );
}

function isTimestamp(value) {
    return Boolean(value && typeof value.toDate === "function");
}

function finiteNumberOrNull(value) {
    if (value === null || value === undefined) return null;
    if (typeof value === "string" && value.trim() === "") return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
}

function resolveCreatedAt(data) {
    for (const key of CREATED_AT_KEYS) {
        const value = data[key];

        if (isTimestamp(value)) return value;
        if (value instanceof Date) {
            if (!Number.isNaN(value.getTime())) return Timestamp.fromDate(value);
            continue;
        }
        if (typeof value === "string" && value.trim()) {
            const millis = Date.parse(value);
            if (!Number.isNaN(millis)) return Timestamp.fromDate(new Date(millis));
        }
        const numeric = finiteNumberOrNull(value);
        if (numeric !== null && numeric > 0) {
            const millis = numeric > 1e12 ? numeric : numeric * 1000;
            const date = new Date(millis);
            if (!Number.isNaN(date.getTime())) return Timestamp.fromDate(date);
        }
    }
    return Timestamp.now();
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

const appName = `backfill-search-tokens-${projectId}`;
const app = getApps().find((candidate) => candidate.name === appName) || initializeApp({ credential: cert(config) }, appName);
const db = getFirestore(app);

const [wallpapersSnapshot, categoriesSnapshot, usersSnapshot] = await Promise.all([
    db.collection("Wallpapers").get(),
    db.collection("Categories").get(),
    db.collection("users").get(),
]);

const writes = [];
let wallpaperTokensUpdated = 0;
let createdAtUpdated = 0;
let categoryOrdersUpdated = 0;
let categoryTokensUpdated = 0;
let userTokensUpdated = 0;

let maxOrder = 0;
for (const doc of categoriesSnapshot.docs) {
    const number = finiteNumberOrNull(doc.data()?.order);
    if (number !== null) maxOrder = Math.max(maxOrder, number);
}

for (const doc of categoriesSnapshot.docs) {
    const data = doc.data() || {};
    const patch = {};
    const order = data.order;

    if (!(typeof order === "number" && Number.isFinite(order))) {
        const parsed = finiteNumberOrNull(order);
        if (parsed !== null) {
            patch.order = parsed;
        } else {
            maxOrder += 1;
            patch.order = maxOrder;
        }
        categoryOrdersUpdated += 1;
    }

    const tokens = buildSearchTokens([data.name]);
    if (!sameTokens(data.searchTokens, tokens)) {
        patch.searchTokens = tokens;
        categoryTokensUpdated += 1;
    }

    if (Object.keys(patch).length > 0) {
        writes.push({ ref: doc.ref, data: patch });
    }
}

for (const doc of wallpapersSnapshot.docs) {
    const data = doc.data() || {};
    const patch = {};

    const tags = Array.isArray(data.tags) ? data.tags : [];
    const tokens = buildSearchTokens([data.title, ...tags]);
    if (!sameTokens(data.searchTokens, tokens)) {
        patch.searchTokens = tokens;
        wallpaperTokensUpdated += 1;
    }

    if (!isTimestamp(data.createdAt)) {
        patch.createdAt = resolveCreatedAt(data);
        createdAtUpdated += 1;
    }

    if (Object.keys(patch).length > 0) {
        writes.push({ ref: doc.ref, data: patch });
    }
}

for (const doc of usersSnapshot.docs) {
    const data = doc.data() || {};
    const tokens = buildSearchTokens([data.email, data.displayName]);
    if (!sameTokens(data.searchTokens, tokens)) {
        writes.push({ ref: doc.ref, data: { searchTokens: tokens } });
        userTokensUpdated += 1;
    }
}

await commitWrites(db, writes);

console.log(
    `Backfilled ${projectId}: ${wallpaperTokensUpdated} wallpaper token(s), ` +
    `${categoryTokensUpdated} category token(s), ${userTokensUpdated} user token(s), ` +
    `${createdAtUpdated} createdAt value(s), ${categoryOrdersUpdated} category order(s).`
);
