import { z } from "zod";

const documentId = z.string().min(1).max(200).regex(/^[^/]+$/, "Invalid document ID");

export const wallpaperWriteSchema = z
    .object({
        title: z.string().trim().min(1).max(100),
        categoryIds: z.array(documentId).min(1).max(100),
        thumbnail_url: z.string().url().max(2000),
        full_url: z.string().url().max(2000),
        color_palette: z.array(z.string().trim().min(1).max(40)).min(1).max(5),
        isActive: z.boolean(),
        isPremium: z.boolean(),
        tags: z.array(z.string().trim().max(60)).max(50),
        info: z.string().max(5000),
    })
    .strict();

export const wallpaperUpdateSchema = wallpaperWriteSchema.partial().refine(
    (value) => Object.keys(value).length > 0,
    "No fields to update"
);

export const categoryCreateSchema = z
    .object({
        id: documentId.optional(),
        name: z.string().trim().min(1).max(50),
        thumbnail: z.string().url().max(2000),
        order: z.number().int().min(0).max(1_000_000),
        isActive: z.boolean(),
        isVirtual: z.boolean(),
    })
    .strict();

export const categoryUpdateSchema = categoryCreateSchema.omit({ id: true }).partial().refine(
    (value) => Object.keys(value).length > 0,
    "No fields to update"
);

export type WallpaperWriteInput = z.infer<typeof wallpaperWriteSchema>;
export type WallpaperUpdateInput = z.infer<typeof wallpaperUpdateSchema>;
export type CategoryCreateInput = z.infer<typeof categoryCreateSchema>;
export type CategoryUpdateInput = z.infer<typeof categoryUpdateSchema>;
