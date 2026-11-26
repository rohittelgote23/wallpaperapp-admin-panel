import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth/session-cookie-name";

/**
 * Server-side route guard. The verification route runs in the Node runtime
 * (it uses firebase-admin), so the edge proxy calls it with the incoming cookie.
 * /api/session is excluded from the matcher to avoid recursion.
 */
export async function proxy(request: NextRequest) {
    const sessionCookie = request.cookies.get(SESSION_COOKIE)?.value;

    if (!sessionCookie) {
        return NextResponse.redirect(new URL("/login", request.url));
    }

    try {
        const response = await fetch(new URL("/api/session", request.url), {
            headers: { cookie: `${SESSION_COOKIE}=${sessionCookie}` },
            cache: "no-store",
        });

        if (response.ok) {
            const info = (await response.json()) as { uid: string | null; isAdmin: boolean };
            if (info.uid && info.isAdmin) return NextResponse.next();
        }
    } catch {
        // Fall through to redirect; never render a protected route unverified.
    }

    return NextResponse.redirect(new URL("/login", request.url));
}

export const config = {
    matcher: ["/((?!api|_next/static|_next/image|favicon.ico|login).*)"],
};
