"use client";

import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { signInWithEmailAndPassword } from "firebase/auth";
import { useAuth } from "@/lib/auth/auth-provider";
import { useAppStore } from "@/store/app-store";
import { initializeFirebase, getFirebaseInstances } from "@/lib/firebase/config";
import { getAvailableApps, getAppConfig } from "@/lib/config/apps";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";


export default function LoginView() {
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [selectedApp, setSelectedApp] = useState("");
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    const router = useRouter();
    const { user: authUser, isAdmin, refreshSession } = useAuth();

    const { setActiveApp } = useAppStore();
    const availableApps = useMemo(() => getAvailableApps(), []);

    useEffect(() => {
        // Always default to 'lumio' if available, otherwise first app
        if (availableApps.length > 0) {
            const lumioApp = availableApps.find(app => app.id === "lumio");
            setSelectedApp(lumioApp ? lumioApp.id : availableApps[0].id);
        }
    }, [availableApps]);

    useEffect(() => {
        // AuthProvider checks the `admin_users` document asynchronously.
        // Navigate only after it confirms this user is an admin, otherwise
        // the dashboard guard sends us straight back to /login.
        if (authUser && isAdmin) {
            router.push("/");
        }
    }, [authUser, isAdmin, router]);

    const handleLogin = async (e: React.FormEvent) => {
        e.preventDefault();
        setError("");
        setLoading(true);

        try {
            if (!selectedApp) {
                setError("Please select an app");
                setLoading(false);
                return;
            }

            // Login is always against the Lumio auth project; the selected app
            // only decides which Firestore project the admin manages.
            const config = getAppConfig("lumio");

            if (!config) {
                setError("App configuration not found. Please check your environment variables.");
                setLoading(false);
                return;
            }

            initializeFirebase(config.firebase);
            const { auth } = getFirebaseInstances();

            // Login
            const userCredential = await signInWithEmailAndPassword(auth, email, password);

            // Exchange the ID token for an httpOnly session cookie so server
            // actions can verify the caller independently of the client guard.
            const idToken = await userCredential.user.getIdToken();
            const sessionResponse = await fetch("/api/session", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ idToken }),
            });

            if (!sessionResponse.ok) {
                const details = (await sessionResponse.json().catch(() => ({}))) as { error?: string };
                if (details.error === "Too many attempts. Try again shortly.") {
                    throw new Error(details.error);
                }
                if (sessionResponse.status === 401) {
                    throw new Error("This account is not authorized as an admin.");
                }
                throw new Error("Unable to start an admin session. Please try again.");
            }

            // Refresh the server-backed admin check before enabling the dashboard.
            await refreshSession();

            setActiveApp(selectedApp);
            setLoading(false);
        } catch (err) {
            const message = err instanceof Error ? err.message : "";
            console.error("Login failed:", message || "Unknown error");
            const showDetail =
                message.startsWith("This account") ||
                message.startsWith("Too many") ||
                message.startsWith("Unable to start");
            setError(showDetail ? message : "Invalid credentials or admin access denied.");
            setLoading(false);
        }
    };

    if (availableApps.length === 0) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100 dark:from-gray-900 dark:to-gray-800 p-4">
                <Card className="w-full max-w-md">
                    <CardHeader>
                        <CardTitle className="text-2xl font-bold text-center text-red-600">
                            Configuration Error
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <p className="text-center text-muted-foreground">
                            No apps configured. Please add Firebase configurations to your .env.local file.
                        </p>
                    </CardContent>
                </Card>
            </div>
        );
    }

    return (
        <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100 dark:from-gray-900 dark:to-gray-800 p-4">
            <Card className="w-full max-w-md">
                <CardHeader className="space-y-1">
                    <CardTitle className="text-2xl font-bold text-center">Admin Panel</CardTitle>
                    <CardDescription className="text-center">
                        Sign in to access the wallpaper management dashboard
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <form onSubmit={handleLogin} className="space-y-4">
                        <div className="text-center py-2">
                            <p className="text-sm text-muted-foreground">
                                Signing in to <span className="font-semibold text-foreground">Lumio Walls Admin</span>
                            </p>
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="email">Email</Label>
                            <Input
                                id="email"
                                type="email"
                                placeholder="admin@gmail.com"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                required
                                disabled={loading}
                            />
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="password">Password</Label>
                            <Input
                                id="password"
                                type="password"
                                placeholder="••••••••"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                required
                                disabled={loading}
                            />
                        </div>

                        {error && (
                            <div className="text-sm text-red-600 bg-red-50 dark:bg-red-900/20 dark:text-red-400 p-3 rounded-md">
                                {error}
                            </div>
                        )}

                        <Button type="submit" className="w-full" disabled={loading}>
                            {loading ? "Signing in..." : "Sign In"}
                        </Button>
                    </form>
                </CardContent>
            </Card>
        </div>
    );
}
