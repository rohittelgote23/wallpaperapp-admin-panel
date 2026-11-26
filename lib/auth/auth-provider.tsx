"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { User, onAuthStateChanged, signOut as firebaseSignOut } from "firebase/auth";
import { useRouter } from "next/navigation";
import { useAppStore } from "@/store/app-store";
import { getFirebaseInstances, initializeFirebase } from "@/lib/firebase/config";
import { getAppConfig } from "@/lib/config/apps";
import { setCloudinaryConfig } from "@/lib/cloudinary/config";

interface AuthContextType {
    user: User | null;
    loading: boolean;
    isAdmin: boolean;
    signOut: () => Promise<void>;
    refreshSession: () => Promise<boolean>;
}

const AuthContext = createContext<AuthContextType>({
    user: null,
    loading: true,
    isAdmin: false,
    signOut: async () => { },
    refreshSession: async () => false,
});

export const useAuth = () => useContext(AuthContext);

interface SessionInfo {
    uid: string | null;
    isAdmin: boolean;
}

async function fetchSessionInfo(): Promise<SessionInfo> {
    const response = await fetch("/api/session", { cache: "no-store" });
    if (!response.ok) throw new Error("Session check failed");
    return (await response.json()) as SessionInfo;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
    const [user, setUser] = useState<User | null>(null);
    const [loading, setLoading] = useState(true);
    const [isAdmin, setIsAdmin] = useState(false);
    const router = useRouter();

    const { activeAppId, currentUser, setCurrentUser, hasHydrated } = useAppStore();

    const refreshSession = useCallback(async (): Promise<boolean> => {
        try {
            const info = await fetchSessionInfo();
            const authorized = Boolean(info.isAdmin);
            setIsAdmin(authorized);
            setCurrentUser(
                authorized && info.uid
                    ? {
                          uid: info.uid,
                          email: currentUser?.email || "",
                          role: "admin",
                      }
                    : null
            );
            return authorized;
        } catch {
            setIsAdmin(false);
            setCurrentUser(null);
            return false;
        }
    }, [currentUser?.email, setCurrentUser]);

    useEffect(() => {
        // Wait for the persisted store before deciding whether to render the dashboard.
        if (!hasHydrated) return;

        // Authentication is always Lumio so SSO works across both managed apps.
        const lumioConfig = getAppConfig("lumio");
        if (!lumioConfig) {
            console.error("Lumio configuration not found!");
            setLoading(false);
            return;
        }

        try {
            initializeFirebase(lumioConfig.firebase);
            const { auth } = getFirebaseInstances();
            let active = true;
            let generation = 0;

            const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
                const requestId = ++generation;
                setUser(firebaseUser);
                setLoading(true);

                if (!firebaseUser) {
                    setIsAdmin(false);
                    setCurrentUser(null);
                    setLoading(false);
                    return;
                }

                try {
                    // The httpOnly session cookie is the source of truth for admin access.
                    const info = await fetchSessionInfo();
                    if (!active || requestId !== generation) return;

                    const authorized = Boolean(info.isAdmin && info.uid === firebaseUser.uid);
                    setIsAdmin(authorized);
                    setCurrentUser(
                        authorized
                            ? { uid: firebaseUser.uid, email: firebaseUser.email || "", role: "admin" }
                            : null
                    );
                } catch {
                    if (!active || requestId !== generation) return;
                    setIsAdmin(false);
                    setCurrentUser(null);
                } finally {
                    if (active && requestId === generation) setLoading(false);
                }
            });

            return () => {
                active = false;
                unsubscribe();
            };
        } catch (error) {
            console.error("Auth initialization error:", error instanceof Error ? error.message : "Unknown error");
            setLoading(false);
        }
    }, [hasHydrated, setCurrentUser]);

    useEffect(() => {
        const config = activeAppId ? getAppConfig(activeAppId) : getAppConfig("lumio");
        if (config) setCloudinaryConfig(config.cloudinary);
    }, [activeAppId]);

    const signOut = async () => {
        try {
            const response = await fetch("/api/session", { method: "DELETE" });
            if (!response.ok) throw new Error("Failed to clear server session");
        } catch (error) {
            console.error("Sign out error:", error instanceof Error ? error.message : "Unknown error");
        } finally {
            try {
                const { auth } = getFirebaseInstances();
                await firebaseSignOut(auth);
            } catch {
                // The server session is already gone; clear local state regardless.
            }
            setUser(null);
            setIsAdmin(false);
            setCurrentUser(null);
            router.push("/login");
        }
    };

    return (
        <AuthContext.Provider
            value={{
                user,
                loading,
                isAdmin,
                signOut,
                refreshSession,
            }}
        >
            {children}
        </AuthContext.Provider>
    );
}
