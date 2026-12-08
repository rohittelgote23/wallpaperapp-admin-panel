// Usage: node scripts/grant-admin.mjs --email=bigcats@gmail.com
// Resolves a Firebase Auth user by email and grants admin access in the Lumio
// auth project. Stale admin_users documents for the same email are removed, so
// deleting/recreating an Auth user (which changes its UID) cannot leave a dead
// or unsafe grant behind. Uses server-only Admin SDK credentials.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp } from "firebase-admin/firestore";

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

loadEnvLocal();

const emailArg = process.argv.find((arg) => arg.startsWith("--email="))?.slice("--email=".length)?.trim() || "";
const email = emailArg.toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Provide a valid admin email: --email=name@example.com");
}

const projectId = process.env.NEXT_PUBLIC_LUMIO_FIREBASE_PROJECT_ID || "lumiowalls";
const config = {
    projectId: process.env.LUMIO_FIREBASE_ADMIN_PROJECT_ID || process.env.FIREBASE_ADMIN_PROJECT_ID || "",
    clientEmail: process.env.LUMIO_FIREBASE_ADMIN_CLIENT_EMAIL || process.env.FIREBASE_ADMIN_CLIENT_EMAIL || "",
    privateKey: processKey(process.env.LUMIO_FIREBASE_ADMIN_PRIVATE_KEY || process.env.FIREBASE_ADMIN_PRIVATE_KEY) || "",
};
if (!config.projectId || !config.clientEmail || !config.privateKey) {
    throw new Error("Firebase Admin configuration is not available");
}

const appName = `grant-admin-${projectId}`;
const app = getApps().find((candidate) => candidate.name === appName) || initializeApp({ credential: cert(config) }, appName);
const auth = getAuth(app);
const db = getFirestore(app);

let user;
try {
    user = await auth.getUserByEmail(email);
} catch (error) {
    throw new Error(`No Firebase Auth user found for ${email}: ${error?.code || "unknown error"}`);
}
if (user.disabled) {
    throw new Error(`Firebase Auth user ${email} is disabled`);
}

const snapshot = await db.collection("admin_users").get();
const batch = db.batch();
let removed = 0;
let updated = false;

for (const doc of snapshot.docs) {
    const docEmail = String(doc.data()?.email || "").toLowerCase();
    if (docEmail !== email) continue;

    if (doc.id === user.uid) {
        batch.set(doc.ref, { email, role: "admin", updatedAt: Timestamp.now() }, { merge: true });
        updated = true;
    } else {
        batch.delete(doc.ref);
        removed += 1;
    }
}

if (!updated) {
    batch.set(db.collection("admin_users").doc(user.uid), {
        email,
        role: "admin",
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
    });
}

await batch.commit();
console.log(`Granted admin access to ${email} (${user.uid}); removed ${removed} stale grant(s).`);
