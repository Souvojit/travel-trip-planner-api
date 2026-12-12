const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { AppError } = require('./errorMiddleware');

const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5MB
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

const ensureUploadDir = () => {
  if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  }
};

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureUploadDir();
    cb(null, UPLOAD_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const baseName = path
      .basename(file.originalname, ext)
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 50);
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `${baseName || 'image'}-${uniqueSuffix}${ext}`);
  },
});

const fileFilter = (_req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  if (!ALLOWED_MIME_TYPES.has(file.mimetype) || !ALLOWED_EXTENSIONS.has(ext)) {
    return cb(
      new AppError('Invalid file type. Only JPEG, JPG, PNG, and WEBP images are allowed.', 400)
    );
  }
  cb(null, true);
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
  },
});

const MAX_DESTINATION_IMAGES = 5;

const cleanupTempFiles = (files) => {
  for (const file of files) {
    if (file && file.path) {
      fs.unlink(file.path, () => {});
    }
  }
};

const createMultiFieldUpload = (fieldNames, maxCount, assignToReq) => {
  const fields = fieldNames.map((name) => ({ name, maxCount }));
  const handler = upload.fields(fields);

  return (req, res, next) => {
    handler(req, res, (err) => {
      if (err) {
        return next(err);
      }

      const collected = [];
      for (const name of fieldNames) {
        if (req.files && Array.isArray(req.files[name])) {
          collected.push(...req.files[name]);
        }
      }

      if (collected.length > maxCount) {
        cleanupTempFiles(collected);
        return next(
          new AppError(
            `Too many files uploaded. Maximum allowed is ${maxCount} image(s) at once.`,
            400
          )
        );
      }

      assignToReq(req, collected);
      next();
    });
  };
};

const uploadProfileImageMiddleware = createMultiFieldUpload(
  ['image', 'profileImage'],
  1,
  (req, files) => {
    req.file = files[0] || null;
  }
);

const uploadDestinationImagesMiddleware = createMultiFieldUpload(
  ['images', 'image'],
  MAX_DESTINATION_IMAGES,
  (req, files) => {
    req.files = files;
  }
);

module.exports = {
  upload,
  uploadProfileImageMiddleware,
  uploadDestinationImagesMiddleware,
};
