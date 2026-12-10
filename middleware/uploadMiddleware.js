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

const uploadProfileImageMiddleware = (req, res, next) => {
  const handler = upload.fields([
    { name: 'image', maxCount: 1 },
    { name: 'profileImage', maxCount: 1 },
  ]);

  handler(req, res, (err) => {
    if (err) {
      return next(err);
    }
    const uploadedFile =
      (req.files && req.files.image && req.files.image[0]) ||
      (req.files && req.files.profileImage && req.files.profileImage[0]) ||
      null;
    if (uploadedFile) {
      req.file = uploadedFile;
    }
    next();
  });
};

const uploadDestinationImagesMiddleware = upload.array('images', 5);

module.exports = {
  upload,
  uploadProfileImageMiddleware,
  uploadDestinationImagesMiddleware,
};
