"use client";

import { useEffect, useState } from "react";
import { getCategories } from "@/app/actions/categories";
import { useAppStore } from "@/store/app-store";
import { Category } from "@/types/category";

interface CachedCategories {
    data: Category[];
    total: number;
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const cache = new Map<string, { value: CachedCategories; at: number }>();
const inflight = new Map<string, Promise<CachedCategories>>();

async function loadAllCategories(projectId: string): Promise<CachedCategories> {
    let cursor: string | null = null;
    let total = 0;
    const data: Category[] = [];

    for (let page = 0; page < 10; page += 1) {
        const result = await getCategories(projectId, 1, 1000, cursor);
        data.push(...result.data);
        total = result.total;
        cursor = result.nextCursor;
        if (!cursor) break;
    }

    return { data, total };
}

/** One cached category lookup shared by every view that only needs category names. */
export function getCachedCategories(projectId: string, force = false): Promise<CachedCategories> {
    const cached = cache.get(projectId);
    if (!force && cached && Date.now() - cached.at < CACHE_TTL_MS) {
        return Promise.resolve(cached.value);
    }

    const pending = inflight.get(projectId);
    if (pending && !force) return pending;

    const request = loadAllCategories(projectId)
        .then((value) => {
            cache.set(projectId, { value, at: Date.now() });
            return value;
        })
        .finally(() => inflight.delete(projectId));

    inflight.set(projectId, request);
    return request;
}

export function invalidateCategoryCache(projectId?: string) {
    if (projectId) {
        cache.delete(projectId);
        return;
    }
    cache.clear();
}

export function useCategories() {
    const { getActiveConfig, hasHydrated } = useAppStore();
    const projectId = hasHydrated ? getActiveConfig()?.firebase.projectId ?? null : null;
    const [categories, setCategories] = useState<Category[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (!projectId) return;

        let active = true;
        // Loading state must precede the asynchronous category lookup.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setLoading(true);
        getCachedCategories(projectId)
            .then((result) => {
                if (active) setCategories(result.data);
            })
            .catch((error) => {
                if (active) console.error("Error loading categories:", error);
            })
            .finally(() => {
                if (active) setLoading(false);
            });

        return () => {
            active = false;
        };
    }, [projectId]);

    return { categories, loading };
}
