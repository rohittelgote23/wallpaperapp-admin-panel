/**
 * Server-side allowlist of Firebase project IDs that server actions may touch.
 *
 * Never accept an arbitrary projectId from the browser: `requireAdmin()` checks
 * this list before any Admin SDK connection is opened.
 */
const configuredIds = [
    process.env.NEXT_PUBLIC_LUMIO_FIREBASE_PROJECT_ID || "lumiowalls",
    process.env.NEXT_PUBLIC_BHIM_FIREBASE_PROJECT_ID || "dhamma-walls",
];

export const ALLOWED_PROJECT_IDS = new Set(configuredIds.filter(Boolean));

export function isAllowedProject(projectId: string): boolean {
    return typeof projectId === "string" && ALLOWED_PROJECT_IDS.has(projectId);
}
