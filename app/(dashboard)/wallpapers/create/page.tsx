"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAppStore } from "@/store/app-store";
import { createWallpaper } from "@/app/actions/wallpapers";
import { WallpaperForm } from "@/components/wallpapers/wallpaper-form";
import { WallpaperInput } from "@/lib/validations/wallpaper";
import { Button } from "@/components/ui/button";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { invalidateCategoryCache } from "@/hooks/use-categories";

export default function CreateWallpaperPage() {
    const router = useRouter();
    const [error, setError] = useState("");
    const { getActiveConfig, hasHydrated } = useAppStore();
    const activeConfig = hasHydrated ? getActiveConfig() : null;

    const handleSubmit = async (data: WallpaperInput) => {
        if (!activeConfig) {
            setError("Please select an app first.");
            return;
        }

        setError("");
        try {
            await createWallpaper(activeConfig.firebase.projectId, data);
            invalidateCategoryCache(activeConfig.firebase.projectId);
            router.push("/wallpapers");
        } catch (submitError) {
            console.error("Error creating wallpaper:", submitError instanceof Error ? submitError.message : "Unknown error");
            setError("Failed to create wallpaper. Please check the fields and try again.");
        }
    };

    return (
        <div className="space-y-6">
            <div className="flex items-center gap-4">
                <Link href="/wallpapers">
                    <Button variant="ghost" size="sm">
                        <ArrowLeft className="mr-2 h-4 w-4" />
                        Back
                    </Button>
                </Link>
                <div>
                    <h1 className="text-3xl font-bold tracking-tight">Create Wallpaper</h1>
                    <p className="text-muted-foreground">Add a new wallpaper to your collection</p>
                </div>
            </div>

            {error && (
                <p className="text-sm text-red-600 bg-red-50 dark:bg-red-900/20 p-3 rounded-md">
                    {error}
                </p>
            )}

            <WallpaperForm onSubmit={handleSubmit} submitLabel="Create Wallpaper" />
        </div>
    );
}
