const express = require('express');
const {
  register,
  login,
  getProfile,
  updateProfile,
  uploadProfileImage,
} = require('../controllers/authController');
const { protect } = require('../middleware/authMiddleware');
const { uploadProfileImageMiddleware } = require('../middleware/uploadMiddleware');

const router = express.Router();

// Public authentication routes
router.post('/auth/register', register);
router.post('/auth/login', login);

// Authenticated profile routes
router.get('/profile', protect, getProfile);
router.put('/profile', protect, updateProfile);
router.post('/profile/image', protect, uploadProfileImageMiddleware, uploadProfileImage);

module.exports = router;
