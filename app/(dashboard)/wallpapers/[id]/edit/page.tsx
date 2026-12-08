"use client";

import { useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import { useAppStore } from "@/store/app-store";
import { getWallpaper, updateWallpaper } from "@/app/actions/wallpapers";
import { WallpaperForm } from "@/components/wallpapers/wallpaper-form";
import { WallpaperInput } from "@/lib/validations/wallpaper";
import { Wallpaper } from "@/types/wallpaper";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { invalidateCategoryCache } from "@/hooks/use-categories";

export default function EditWallpaperPage() {
    const [wallpaper, setWallpaper] = useState<Wallpaper | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const router = useRouter();
    const params = useParams();
    const { getActiveConfig, hasHydrated } = useAppStore();
    const activeConfig = hasHydrated ? getActiveConfig() : null;

    useEffect(() => {
        async function loadWallpaper() {
            if (!activeConfig || !params.id) return;

            try {
                const data = await getWallpaper(
                    activeConfig.firebase.projectId,
                    params.id as string
                );
                setWallpaper(data);
            } catch (loadError) {
                console.error("Error loading wallpaper:", loadError instanceof Error ? loadError.message : "Unknown error");
            } finally {
                setLoading(false);
            }
        }

        loadWallpaper();
    }, [activeConfig, params.id]);

    const handleSubmit = async (data: WallpaperInput) => {
        if (!activeConfig || !params.id) return;

        setError("");
        try {
            await updateWallpaper(
                activeConfig.firebase.projectId,
                params.id as string,
                data
            );
            invalidateCategoryCache(activeConfig.firebase.projectId);
            router.push("/wallpapers");
        } catch (submitError) {
            console.error("Error updating wallpaper:", submitError instanceof Error ? submitError.message : "Unknown error");
            setError("Failed to update wallpaper. Please check the fields and try again.");
        }
    };

    if (loading) {
        return (
            <div className="space-y-4">
                <Skeleton className="h-12 w-64" />
                <Skeleton className="h-96 w-full" />
            </div>
        );
    }

    if (!wallpaper) {
        return (
            <div className="flex h-64 items-center justify-center">
                <p className="text-muted-foreground">Wallpaper not found</p>
            </div>
        );
    }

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
                    <h1 className="text-3xl font-bold tracking-tight">Edit Wallpaper</h1>
                    <p className="text-muted-foreground">Update wallpaper details</p>
                </div>
            </div>

            {error && (
                <p className="text-sm text-red-600 bg-red-50 dark:bg-red-900/20 p-3 rounded-md">
                    {error}
                </p>
            )}

            <WallpaperForm
                initialData={wallpaper}
                onSubmit={handleSubmit}
                submitLabel="Update Wallpaper"
            />
        </div>
    );
}
