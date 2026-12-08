"use client";

import { useState, useEffect } from "react";
import { useAppStore } from "@/store/app-store";
import { createCategory, updateCategory } from "@/app/actions/categories";
import { Category, CategoryFormData } from "@/types/category";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
    Dialog,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { CloudinaryUpload } from "@/components/wallpapers/cloudinary-upload";
import { invalidateCategoryCache } from "@/hooks/use-categories";

interface CategoryDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    category?: Category | null;
    onSuccess: () => void;
}

export function CategoryDialog({
    open,
    onOpenChange,
    category,
    onSuccess,
}: CategoryDialogProps) {
    const { getActiveConfig } = useAppStore();
    const activeConfig = getActiveConfig();

    const [formData, setFormData] = useState<CategoryFormData>({
        name: "",
        thumbnail: "",
        order: 0,
        isActive: true,
        isVirtual: false,
    });
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        if (category) {
            setFormData({
                name: category.name,
                thumbnail: category.thumbnail,
                order: category.order,
                isActive: category.isActive,
                isVirtual: category.isVirtual,
            });
        } else {
            setFormData({
                name: "",
                thumbnail: "",
                order: 0,
                isActive: true,
                isVirtual: false,
                id: "",
            });
        }
    }, [category, open]);

    const handleSubmit = async () => {
        if (!activeConfig) return;

        setError("");
        if (!activeConfig.cloudinary.cloudName || !activeConfig.cloudinary.uploadPreset) {
            setError("Cloudinary is not configured for this app.");
            return;
        }

        setLoading(true);
        try {
            const projectId = activeConfig.firebase.projectId;
            const payload = { ...formData };
            if (!payload.id) delete payload.id;

            if (category) {
                await updateCategory(projectId, category.id, payload);
            } else {
                await createCategory(projectId, payload);
            }
            invalidateCategoryCache(projectId);
            onSuccess();
            onOpenChange(false);
        } catch (saveError) {
            console.error("Error saving category:", saveError instanceof Error ? saveError.message : "Unknown error");
            setError("Failed to save category. Please check the fields and try again.");
        } finally {
            setLoading(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange} modal={false}>
            <DialogContent
                className="max-w-md"
                onInteractOutside={(e) => e.preventDefault()}
                onPointerDownOutside={(e) => e.preventDefault()}
                onFocusOutside={(e) => e.preventDefault()}
            >
                <DialogHeader>
                    <DialogTitle>
                        {category ? "Edit Category" : "Create Category"}
                    </DialogTitle>
                </DialogHeader>
                <div className="space-y-4">
                    {!category && (
                        <div>
                            <Label htmlFor="id">Category ID (Optional - Auto-generated if empty)</Label>
                            <Input
                                id="id"
                                value={formData.id || ""}
                                onChange={(e) => setFormData({ ...formData, id: e.target.value })}
                                placeholder="e.g. nature-wallpapers"
                            />
                            <p className="text-xs text-muted-foreground mt-1">
                                Leave empty to auto-generate. Must be unique.
                            </p>
                        </div>
                    )}
                    <div>
                        <Label htmlFor="name">Name</Label>
                        <Input
                            id="name"
                            value={formData.name}
                            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        />
                    </div>

                    <div>
                        <Label>Thumbnail</Label>
                        <div className="mt-2">
                            <CloudinaryUpload
                                buttonText="Upload Thumbnail"
                                onUploadSuccess={(result) =>
                                    setFormData({ ...formData, thumbnail: result.url })
                                }
                            />
                        </div>
                        {formData.thumbnail && (
                            <img
                                src={formData.thumbnail}
                                alt="Preview"
                                className="mt-2 h-24 w-24 rounded object-cover"
                            />
                        )}
                    </div>

                    <div>
                        <Label htmlFor="order">Order</Label>
                        <Input
                            id="order"
                            type="number"
                            min={0}
                            value={formData.order}
                            onChange={(e) => {
                                const val = parseInt(e.target.value);
                                const safeVal = isNaN(val) ? 0 : val;
                                setFormData({ ...formData, order: safeVal < 0 ? 0 : safeVal });
                            }}
                        />
                    </div>

                    <div className="flex items-center space-x-2">
                        <Switch
                            id="isActive"
                            checked={formData.isActive}
                            onCheckedChange={(checked) =>
                                setFormData({ ...formData, isActive: checked })
                            }
                        />
                        <Label htmlFor="isActive">Active</Label>
                    </div>

                    <div className="flex items-center space-x-2">
                        <Switch
                            id="isVirtual"
                            checked={formData.isVirtual}
                            onCheckedChange={(checked) =>
                                setFormData({ ...formData, isVirtual: checked })
                            }
                        />
                        <Label htmlFor="isVirtual">Virtual</Label>
                    </div>
                </div>
                {error && (
                    <p className="text-sm text-red-600 bg-red-50 dark:bg-red-900/20 p-2 rounded-md">
                        {error}
                    </p>
                )}
                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)}>
                        Cancel
                    </Button>
                    <Button onClick={handleSubmit} disabled={loading}>
                        {loading ? "Saving..." : (category ? "Update" : "Create")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
