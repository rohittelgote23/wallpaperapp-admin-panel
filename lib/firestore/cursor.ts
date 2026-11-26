interface EncodedCursor {
    v: 1;
    k: string;
    p: string;
}

/**
 * Opaque cursor for cursor-based pagination. It stores the last document path
 * and a hash of the query filters so a cursor cannot be replayed against a
 * different query. The server re-reads that one document and calls startAfter.
 */
export function encodeCursor(queryKey: string, documentPath: string): string {
    const payload: EncodedCursor = { v: 1, k: queryKey, p: documentPath };
    return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeCursor(
    cursor: string | null | undefined,
    queryKey: string,
    collection: string
): string | null {
    if (!cursor) return null;

    try {
        const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as EncodedCursor;
        if (parsed.v !== 1 || parsed.k !== queryKey) return null;
        if (!parsed.p.startsWith(`${collection}/`)) return null;
        if (parsed.p.includes("..") || parsed.p.split("/").length !== 2) return null;
        return parsed.p;
    } catch {
        return null;
    }
}

export function makeQueryKey(prefix: string, filters: Record<string, unknown>): string {
    return Buffer.from(JSON.stringify({ prefix, filters }), "utf8").toString("base64url");
}
