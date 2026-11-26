import { App, cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { isAllowedProject } from "@/lib/config/allowed-projects";

interface AdminConfig {
    projectId: string;
    clientEmail: string;
    privateKey: string;
}

function getAdminConfig(projectId: string): AdminConfig | null {
    const processKey = (key?: string) => key?.replace(/\\n/g, "\n");

    // Lumio Walls
    if (projectId === "lumiowalls" || projectId === process.env.NEXT_PUBLIC_LUMIO_FIREBASE_PROJECT_ID) {
        return {
            projectId: process.env.LUMIO_FIREBASE_ADMIN_PROJECT_ID || process.env.FIREBASE_ADMIN_PROJECT_ID || "",
            clientEmail: process.env.LUMIO_FIREBASE_ADMIN_CLIENT_EMAIL || process.env.FIREBASE_ADMIN_CLIENT_EMAIL || "",
            privateKey: processKey(process.env.LUMIO_FIREBASE_ADMIN_PRIVATE_KEY || process.env.FIREBASE_ADMIN_PRIVATE_KEY) || "",
        };
    }

    // Dhamma Walls (Bhim)
    if (projectId === "dhamma-walls" || projectId === process.env.NEXT_PUBLIC_BHIM_FIREBASE_PROJECT_ID) {
        return {
            projectId: process.env.BHIM_FIREBASE_ADMIN_PROJECT_ID || "",
            clientEmail: process.env.BHIM_FIREBASE_ADMIN_CLIENT_EMAIL || "",
            privateKey: processKey(process.env.BHIM_FIREBASE_ADMIN_PRIVATE_KEY) || "",
        };
    }

    return null;
}

export function getFirebaseAdminApp(projectId: string): App {
    if (!isAllowedProject(projectId)) {
        throw new Error(`Unknown Firebase project: ${projectId}`);
    }

    const existingApp = getApps().find((app) => app.name === projectId);
    if (existingApp) return existingApp;

    const config = getAdminConfig(projectId);
    if (!config || !config.projectId || !config.privateKey || !config.clientEmail) {
        // Never fall back to a default app: that would let an unknown projectId
        // silently resolve to a privileged app.
        throw new Error(`Firebase Admin configuration missing for project: ${projectId}`);
    }

    return initializeApp(
        {
            credential: cert({
                projectId: config.projectId,
                clientEmail: config.clientEmail,
                privateKey: config.privateKey,
            }),
        },
        projectId
    );
}

export const getAdminDb = (projectId: string) => getFirestore(getFirebaseAdminApp(projectId));
export const getAdminAuth = (projectId: string) => getAuth(getFirebaseAdminApp(projectId));
