import { CloudinaryConfig } from "@/types/app-config";

interface CloudinaryWidgetError {
    message?: string;
}

interface CloudinaryUploadedFile {
    secure_url: string;
    public_id: string;
    format: string;
    resource_type: string;
}

interface CloudinaryWidgetResult {
    event: string;
    info?: CloudinaryUploadedFile;
}

interface CloudinaryWidgetInstance {
    open(): void;
    close?(): void;
}

interface CloudinaryWidgetApi {
    createUploadWidget(
        options: Record<string, unknown>,
        callback: (error: CloudinaryWidgetError | null, result: CloudinaryWidgetResult) => void
    ): CloudinaryWidgetInstance;
}

declare global {
    interface Window {
        cloudinary?: CloudinaryWidgetApi;
    }
}

let currentConfig: CloudinaryConfig | null = null;

export function setCloudinaryConfig(config: CloudinaryConfig) {
    currentConfig = config;
}

export function getCloudinaryConfig(): CloudinaryConfig {
    if (!currentConfig) {
        throw new Error("Cloudinary not configured. Please select an app first.");
    }
    return currentConfig;
}

export interface CloudinaryUploadResult {
    url: string;
    thumbnail_url: string;
    public_id: string;
    format: string;
    resource_type: string;
}

export function openCloudinaryWidget(
    onSuccess: (result: CloudinaryUploadResult) => void,
    onError?: (error: CloudinaryWidgetError) => void
): void {
    try {
        const config = getCloudinaryConfig();

        if (!window.cloudinary) {
            console.error("Cloudinary widget not loaded");
            onError?.(new Error("Cloudinary widget not loaded"));
            return;
        }

        const widget = window.cloudinary.createUploadWidget(
            {
                cloudName: config.cloudName,
                uploadPreset: config.uploadPreset,
                folder: config.folder,
                sources: ["local", "url", "camera"],
                resourceType: "auto", // Supports images, videos, and GIFs
                maxFileSize: 15000000, // 15MB
                clientAllowedFormats: ["jpg", "jpeg", "png", "gif", "mp4", "webm", "mov"],
                multiple: false,
                cropping: false,
            },
            (error, result) => {
                if (error) {
                    console.error("Cloudinary upload error:", error.message || error);
                    onError?.(error);
                    return;
                }

                if (result.event === "success" && result.info) {
                    const uploadedFile = result.info;

                    // Generate thumbnail URL for images and videos
                    let thumbnailUrl = uploadedFile.secure_url;
                    if (uploadedFile.resource_type === "image") {
                        thumbnailUrl = uploadedFile.secure_url.replace(
                            "/upload/",
                            "/upload/c_thumb,w_400/"
                        );
                    } else if (uploadedFile.resource_type === "video") {
                        // For videos, get a thumbnail
                        thumbnailUrl = uploadedFile.secure_url
                            .replace("/upload/", "/upload/so_0,w_400/")
                            .replace(/\.(mp4|webm|mov)$/, ".jpg");
                    }

                    onSuccess({
                        url: uploadedFile.secure_url,
                        thumbnail_url: thumbnailUrl,
                        public_id: uploadedFile.public_id,
                        format: uploadedFile.format,
                        resource_type: uploadedFile.resource_type,
                    });
                }
            }
        );

        widget.open();
    } catch (error) {
        console.error("Error launching Cloudinary widget:", error);
        onError?.(error instanceof Error ? error : new Error("Cloudinary widget error"));
    }
}
