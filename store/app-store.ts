import { create } from "zustand";
import { persist } from "zustand/middleware";
import { getAppConfig } from "@/lib/config/apps";
import { AppConfig } from "@/types/app-config";

interface CurrentUser {
    uid: string;
    email: string;
    role: string;
}

interface AppStore {
    activeAppId: string | null;
    currentUser: CurrentUser | null;
    hasHydrated: boolean;
    setActiveApp: (appId: string) => void;
    setCurrentUser: (user: CurrentUser | null) => void;
    getActiveConfig: () => AppConfig | null;
    setHasHydrated: (state: boolean) => void;
}

export const useAppStore = create<AppStore>()(
    persist(
        (set, get) => ({
            activeAppId: null,
            currentUser: null,
            hasHydrated: false,

            setActiveApp: (appId: string) => {
                // Never trust an ID that is not in the server-backed app registry.
                if (!getAppConfig(appId)) return;
                set({ activeAppId: appId });
            },

            setCurrentUser: (user) => set({ currentUser: user }),

            getActiveConfig: () => {
                const { activeAppId } = get();
                if (!activeAppId) return null;
                return getAppConfig(activeAppId) || null;
            },

            setHasHydrated: (state) => set({ hasHydrated: state }),
        }),
        {
            name: "admin-app-storage",
            // The httpOnly cookie owns identity; only the app choice is persisted.
            partialize: (state) => ({ activeAppId: state.activeAppId }),
            onRehydrateStorage: () => (state) => {
                if (!state) return;
                if (state.activeAppId && !getAppConfig(state.activeAppId)) {
                    state.activeAppId = null;
                }
                state.setHasHydrated(true);
            },
        }
    )
);
