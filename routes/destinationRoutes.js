const express = require('express');
const mongoose = require('mongoose');
const {
  getAllDestinations,
  getDestinationById,
  createDestination,
  updateDestination,
  deleteDestination,
  uploadDestinationImages,
} = require('../controllers/destinationController');
const { protect } = require('../middleware/authMiddleware');
const { authorizeRoles } = require('../middleware/roleMiddleware');
const { uploadDestinationImagesMiddleware } = require('../middleware/uploadMiddleware');
const { AppError } = require('../middleware/errorMiddleware');

const router = express.Router();

const validateDestinationIdParam = (req, _res, next) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return next(new AppError('Invalid destination ID format.', 400));
  }
  next();
};

// Public routes
router.get('/', getAllDestinations);
router.get('/:id', getDestinationById);

// Admin-only routes
router.post('/', protect, authorizeRoles('admin'), createDestination);
router.put('/:id', protect, authorizeRoles('admin'), updateDestination);
router.delete('/:id', protect, authorizeRoles('admin'), deleteDestination);
router.post(
  '/:id/images',
  protect,
  authorizeRoles('admin'),
  validateDestinationIdParam,
  uploadDestinationImagesMiddleware,
  uploadDestinationImages
);

module.exports = router;
