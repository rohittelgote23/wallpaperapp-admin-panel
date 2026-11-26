import { initializeApp, getApps, FirebaseApp } from "firebase/app";
import { getAuth, Auth } from "firebase/auth";
import { getFirestore, Firestore } from "firebase/firestore";
import { FirebaseConfig } from "@/types/app-config";

let currentApp: FirebaseApp | null = null;
let currentAuth: Auth | null = null;
let currentFirestore: Firestore | null = null;

/** Auth is always initialized for the Lumio project; name the app by projectId. */
export function initializeFirebase(config: FirebaseConfig) {
    try {
        const appName = `admin-${config.projectId || "default"}`;
        const existing = getApps().find((app) => app.name === appName);
        currentApp = existing || initializeApp(config, appName);
        currentAuth = getAuth(currentApp);
        currentFirestore = getFirestore(currentApp);

        return {
            app: currentApp,
            auth: currentAuth,
            firestore: currentFirestore,
        };
    } catch (error) {
        console.error("Error initializing Firebase:", error instanceof Error ? error.message : "Unknown error");
        throw error;
    }
}

export function getFirebaseInstances() {
    if (!currentApp || !currentAuth || !currentFirestore) {
        throw new Error("Firebase not initialized");
    }

    return {
        app: currentApp,
        auth: currentAuth,
        firestore: currentFirestore,
    };
}
