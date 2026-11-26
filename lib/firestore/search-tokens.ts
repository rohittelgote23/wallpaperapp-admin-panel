const MAX_TOKENS = 300;

/** Lowercase, strip punctuation and collapse whitespace so queries match titles/tags predictably. */
export function normalizeSearchText(value: unknown): string {
    if (typeof value !== "string") return "";
    return value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim()
        .replace(/\s+/g, " ");
}

function addPrefixes(tokens: Set<string>, text: string) {
    if (text.length < 2) return;
    for (let i = 2; i <= text.length; i += 1) {
        tokens.add(text.slice(0, i));
        if (tokens.size >= MAX_TOKENS) return;
    }
}

/**
 * Prefix tokens let Firestore answer substring-style searches with
 * `array-contains` instead of scanning a capped subset of the collection.
 * Run `node scripts/backfill-search-tokens.mjs` once for existing documents.
 */
export function buildSearchTokens(...values: unknown[]): string[] {
    const tokens = new Set<string>();

    for (const value of values) {
        const normalized = normalizeSearchText(value);
        if (normalized.length < 2) continue;

        addPrefixes(tokens, normalized);
        if (tokens.size >= MAX_TOKENS) break;

        for (const word of normalized.split(" ")) {
            if (word.length < 2) continue;
            for (let i = 2; i <= word.length; i += 1) {
                tokens.add(word.slice(0, i));
                if (tokens.size >= MAX_TOKENS) return [...tokens];
            }
        }
    }

    return [...tokens];
}

export function getSearchToken(search: string | undefined): string | null {
    const normalized = normalizeSearchText(search);
    return normalized.length >= 2 ? normalized : null;
}
