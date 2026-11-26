import { cookies } from "next/headers";
import { getAdminAuth, getAdminDb } from "@/lib/firebase/admin";
import { isAllowedProject } from "@/lib/config/allowed-projects";
import { SESSION_COOKIE } from "@/lib/auth/session-cookie-name";

export { SESSION_COOKIE };

const AUTH_PROJECT_ID = process.env.NEXT_PUBLIC_LUMIO_FIREBASE_PROJECT_ID || "lumiowalls";
const SESSION_DURATION_MS = 5 * 24 * 60 * 60 * 1000; // 5 days

async function hasAdminDocument(uid: string): Promise<boolean> {
    const adminDoc = await getAdminDb(AUTH_PROJECT_ID)
        .collection("admin_users")
        .doc(uid)
        .get();
    return adminDoc.exists;
}

/**
 * Exchange a Firebase ID token for an httpOnly session cookie.
 * Only users with an admin_users document are allowed to get a session.
 */
export async function createAdminSession(idToken: string): Promise<void> {
    const decoded = await getAdminAuth(AUTH_PROJECT_ID).verifyIdToken(idToken);

    if (!(await hasAdminDocument(decoded.uid))) {
        throw new Error("Unauthorized: admin access required");
    }

    const sessionCookie = await getAdminAuth(AUTH_PROJECT_ID).createSessionCookie(idToken, {
        expiresIn: SESSION_DURATION_MS,
    });

    const cookieStore = await cookies();
    cookieStore.set(SESSION_COOKIE, sessionCookie, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: SESSION_DURATION_MS / 1000,
    });
}

export async function clearAdminSession(): Promise<void> {
    const cookieStore = await cookies();
    cookieStore.delete(SESSION_COOKIE);
}

/** Returns the verified UID from the session cookie, or null if invalid/expired. */
export async function getVerifiedAdminUid(): Promise<string | null> {
    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get(SESSION_COOKIE)?.value;

    if (!sessionCookie) return null;

    try {
        const decoded = await getAdminAuth(AUTH_PROJECT_ID).verifySessionCookie(sessionCookie, true);
        return decoded.uid;
    } catch {
        return null;
    }
}

export async function getSessionInfo(): Promise<{ uid: string | null; isAdmin: boolean }> {
    const uid = await getVerifiedAdminUid();
    if (!uid) return { uid: null, isAdmin: false };
    return { uid, isAdmin: await hasAdminDocument(uid) };
}

/** Revoke the user's refresh tokens and clear the server session on logout. */
export async function revokeAdminSession(): Promise<void> {
    const uid = await getVerifiedAdminUid();
    if (uid) {
        try {
            await getAdminAuth(AUTH_PROJECT_ID).revokeRefreshTokens(uid);
        } catch (error) {
            console.error("Failed to revoke refresh tokens:", error instanceof Error ? error.message : "Unknown error");
        }
    }
    await clearAdminSession();
}

/**
 * Guard for every server action. Throws unless the caller has a valid Firebase
 * session, an admin_users record, and (when provided) an allowlisted project.
 */
export async function requireAdmin(projectId?: string): Promise<string> {
    const uid = await getVerifiedAdminUid();

    if (!uid) {
        throw new Error("Unauthorized: no valid admin session");
    }

    if (projectId !== undefined && !isAllowedProject(projectId)) {
        throw new Error("Unauthorized: unknown project");
    }

    if (!(await hasAdminDocument(uid))) {
        throw new Error("Unauthorized: admin access required");
    }

    return uid;
}
