"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface CursorPageResult<T> {
    data: T[];
    total: number;
    nextCursor: string | null;
}

interface Options<T> {
    /** null until the active app has hydrated; prevents premature server actions. */
    projectId: string | null;
    /** Changing this value resets the cursor stack to page 1. */
    queryKey: string;
    fetchPage: (cursor: string | null) => Promise<CursorPageResult<T>>;
}

/**
 * Keeps one opaque cursor per visited page so deep pages stay cheap. Moving
 * forward stores the cursor returned by the previous page; moving back reuses
 * the stored cursor without another skipped-document scan.
 */
export function useCursorPage<T>({ projectId, queryKey, fetchPage }: Options<T>) {
    const [page, setPage] = useState(1);
    const [cursors, setCursors] = useState<Array<string | null>>([null]);
    const [data, setData] = useState<T[]>([]);
    const [total, setTotal] = useState(0);
    const [nextCursor, setNextCursor] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const requestId = useRef(0);

    const reset = useCallback(() => {
        requestId.current += 1;
        setCursors([null]);
        setPage(1);
        setData([]);
        setTotal(0);
        setNextCursor(null);
        setError(null);
    }, []);

    useEffect(() => {
        // Reset paging state when the active app or filters change.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        reset();
    }, [queryKey, projectId, reset]);

    useEffect(() => {
        if (!projectId) return;

        const request = ++requestId.current;
        const cursor = cursors[page - 1] ?? null;
        // Loading state must precede the asynchronous page fetch.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setLoading(true);

        fetchPage(cursor)
            .then((result) => {
                if (request !== requestId.current) return;
                setData(result.data);
                setTotal(result.total);
                setNextCursor(result.nextCursor);
                setError(null);
            })
            .catch((error) => {
                if (request !== requestId.current) return;
                setData([]);
                setTotal(0);
                setNextCursor(null);
                setError("Failed to load data. Please try again.");
                console.error("Error loading page:", error);
            })
            .finally(() => {
                if (request === requestId.current) setLoading(false);
            });
        // fetchPage is supplied as a stable useCallback by each caller.
    }, [projectId, page, cursors, fetchPage]);

    const goToPage = useCallback(
        (target: number) => {
            if (target < 1 || loading) return;

            setCursors((previous) => {
                const updated = [...previous];
                while (updated.length < target) {
                    updated.push(updated.length === target - 1 ? nextCursor : null);
                }
                return updated;
            });
            setPage(target);
        },
        [loading, nextCursor]
    );

    return {
        page,
        data,
        total,
        loading,
        error,
        nextCursor,
        goToPage,
        reset,
    };
}
