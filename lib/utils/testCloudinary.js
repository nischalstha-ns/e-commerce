// Test Cloudinary configuration
export const testCloudinaryConfig = () => {
    // NOTE: never log the API key — it would leak into the browser console.
    // Uploads are server-side (/api/upload); only the cloud name is public.
    const isConfigured = !!process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;

    if (!isConfigured && process.env.NODE_ENV === 'development') {
        console.error('Missing required Cloudinary environment variables');
        return false;
    }

    return true;
};