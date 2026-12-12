const fs = require('fs').promises;
const cloudinary = require('../config/cloudinary');
const { AppError } = require('../middleware/errorMiddleware');

const safeUnlink = async (filePath) => {
  if (!filePath) return;
  try {
    await fs.unlink(filePath);
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error(`Failed to remove temporary upload file ${filePath}:`, err.message);
    }
  }
};

const assertCloudinaryConfigured = () => {
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env;
  if (
    !CLOUDINARY_CLOUD_NAME ||
    !CLOUDINARY_API_KEY ||
    !CLOUDINARY_API_SECRET ||
    CLOUDINARY_CLOUD_NAME === 'your_cloudinary_cloud_name'
  ) {
    throw new AppError(
      'Cloudinary credentials are not configured. Please set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in .env.',
      500
    );
  }
};

const uploadImage = async (filePath, folder = 'travel-planner') => {
  try {
    assertCloudinaryConfigured();
    const result = await cloudinary.uploader.upload(filePath, {
      folder,
      resource_type: 'image',
    });

    return {
      url: result.secure_url,
      publicId: result.public_id,
    };
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    console.error('Cloudinary upload error:', err?.error?.message || err?.message || err);
    throw new AppError('Failed to upload image to Cloudinary. Please try again later.', 502);
  } finally {
    await safeUnlink(filePath);
  }
};

const uploadMultipleImages = async (files, folder = 'travel-planner/destinations') => {
  if (!Array.isArray(files) || files.length === 0) {
    throw new AppError('Please provide at least one image file to upload.', 400);
  }

  try {
    assertCloudinaryConfigured();
    const uploadResults = await Promise.all(
      files.map((file) =>
        cloudinary.uploader.upload(file.path, {
          folder,
          resource_type: 'image',
        })
      )
    );

    return uploadResults.map((result) => ({
      url: result.secure_url,
      publicId: result.public_id,
    }));
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    console.error('Cloudinary multi-upload error:', err?.error?.message || err?.message || err);
    throw new AppError(
      'Failed to upload destination images to Cloudinary. Please try again later.',
      502
    );
  } finally {
    await Promise.all(files.map((file) => safeUnlink(file.path)));
  }
};

const deleteImage = async (publicId) => {
  if (!publicId) return null;
  assertCloudinaryConfigured();
  return cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
};

module.exports = {
  uploadImage,
  uploadMultipleImages,
  deleteImage,
};
