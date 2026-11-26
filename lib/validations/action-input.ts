import { z } from "zod";

const positiveInt = (max: number, fallback: number) =>
    z.coerce.number().int().min(1).max(max).default(fallback);

export const paginationSchema = z.object({
    page: positiveInt(100000, 1),
    limit: positiveInt(100, 15),
});

export const categoryListSchema = paginationSchema.extend({
    limit: positiveInt(1000, 15),
    search: z.string().trim().max(100).optional(),
    cursor: z.string().min(1).max(200).nullish(),
});

export const wallpaperFilterSchema = paginationSchema.extend({
    search: z.string().trim().max(100).optional(),
    categoryId: z.string().min(1).max(200).optional(),
    isActive: z.boolean().optional(),
    cursor: z.string().min(1).max(200).nullish(),
});

export const userFilterSchema = paginationSchema.extend({
    search: z.string().trim().max(100).optional(),
    cursor: z.string().min(1).max(200).nullish(),
});

export const idSchema = z.string().min(1).max(200);
export const idsSchema = z.array(idSchema).max(500);
export const recentLimitSchema = z.object({
    limit: positiveInt(50, 10),
});

export const categoryOrderSchema = z
    .array(
        z.object({
            id: idSchema,
            order: z.coerce.number().int().min(0).max(1000000),
        })
    )
    .max(500);
