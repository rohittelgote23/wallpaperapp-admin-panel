import { NextResponse } from "next/server";
import {
    getSessionInfo,
    revokeAdminSession,
    createAdminSession,
} from "@/lib/auth/session";

function isAllowedMutation(request: Request): boolean {
    const origin = request.headers.get("origin");
    const fetchSite = request.headers.get("sec-fetch-site");

    // Cross-site browser requests always carry an Origin / Sec-Fetch-Site.
    if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
        return false;
    }

    if (!origin) return true;

    try {
        const allowed = [new URL(request.url).origin];
        if (process.env.NEXT_PUBLIC_APP_URL) {
            allowed.push(new URL(process.env.NEXT_PUBLIC_APP_URL).origin);
        }
        return allowed.includes(new URL(origin).origin);
    } catch {
        return false;
    }
}

const NO_STORE = { "Cache-Control": "no-store" };
const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

/** Per-instance best-effort limit; use a platform WAF/rate limiter in production too. */
function isRateLimited(request: Request, action: string, max: number): boolean {
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const key = `${action}:${ip}`;
    const now = Date.now();
    const bucket = rateLimitBuckets.get(key);

    if (rateLimitBuckets.size > 5000) {
        for (const [entryKey, entry] of rateLimitBuckets) {
            if (entry.resetAt <= now) rateLimitBuckets.delete(entryKey);
        }
    }

    if (!bucket || bucket.resetAt <= now) {
        rateLimitBuckets.set(key, { count: 1, resetAt: now + 60_000 });
        return false;
    }

    bucket.count += 1;
    return bucket.count > max;
}

export async function POST(request: Request) {
    if (!isAllowedMutation(request)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403, headers: NO_STORE });
    }
    if (isRateLimited(request, "session-create", 10)) {
        return NextResponse.json(
            { error: "Too many attempts. Try again shortly." },
            { status: 429, headers: { ...NO_STORE, "Retry-After": "60" } }
        );
    }

    try {
        const body = await request.json();
        const idToken = body?.idToken;

        if (typeof idToken !== "string" || !idToken) {
            return NextResponse.json({ error: "Missing idToken" }, { status: 400, headers: NO_STORE });
        }

        await createAdminSession(idToken);
        return NextResponse.json({ ok: true }, { headers: NO_STORE });
    } catch (error) {
        console.error("Failed to create admin session:", error instanceof Error ? error.message : "Unknown error");
        return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
    }
}

export async function DELETE(request: Request) {
    if (!isAllowedMutation(request)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403, headers: NO_STORE });
    }
    if (isRateLimited(request, "session-delete", 30)) {
        return NextResponse.json(
            { error: "Too many attempts. Try again shortly." },
            { status: 429, headers: { ...NO_STORE, "Retry-After": "60" } }
        );
    }

    await revokeAdminSession();
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
}

export async function GET() {
    const session = await getSessionInfo();
    return NextResponse.json(session, { headers: NO_STORE });
}
