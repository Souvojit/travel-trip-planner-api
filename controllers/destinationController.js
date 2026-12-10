const fs = require('fs').promises;
const destinationService = require('../services/destinationService');
const cloudinaryService = require('../services/cloudinaryService');
const { AppError } = require('../middleware/errorMiddleware');

const cleanupTempFiles = async (files) => {
  if (!Array.isArray(files) || files.length === 0) return;
  await Promise.all(
    files.map((file) =>
      fs.unlink(file.path).catch((err) => {
        if (err.code !== 'ENOENT') {
          console.error(`Failed to delete temp file ${file.path}:`, err.message);
        }
      })
    )
  );
};

const getAllDestinations = async (req, res, next) => {
  try {
    const result = await destinationService.listDestinations(req.query);
    res.status(200).json({
      success: true,
      message: 'Destinations fetched successfully',
      data: result.destinations,
      pagination: result.pagination,
    });
  } catch (err) {
    next(err);
  }
};

const getDestinationById = async (req, res, next) => {
  try {
    const destination = await destinationService.getDestinationById(req.params.id);
    res.status(200).json({
      success: true,
      message: 'Destination fetched successfully',
      data: destination,
    });
  } catch (err) {
    next(err);
  }
};

const createDestination = async (req, res, next) => {
  try {
    const destination = await destinationService.createDestination(req.body);
    res.status(201).json({
      success: true,
      message: 'Destination created successfully',
      data: destination,
    });
  } catch (err) {
    next(err);
  }
};

const updateDestination = async (req, res, next) => {
  try {
    const destination = await destinationService.updateDestination(req.params.id, req.body);
    res.status(200).json({
      success: true,
      message: 'Destination updated successfully',
      data: destination,
    });
  } catch (err) {
    next(err);
  }
};

const deleteDestination = async (req, res, next) => {
  try {
    await destinationService.deleteDestination(req.params.id);
    res.status(200).json({
      success: true,
      message: 'Destination deleted successfully',
      data: null,
    });
  } catch (err) {
    next(err);
  }
};

const uploadDestinationImages = async (req, res, next) => {
  try {
    if (!Array.isArray(req.files) || req.files.length === 0) {
      return next(new AppError('Please provide at least one image file to upload.', 400));
    }

    // Verify destination exists before uploading to Cloudinary
    await destinationService.getDestinationById(req.params.id);

    const uploadedImages = await cloudinaryService.uploadMultipleImages(
      req.files,
      'travel-planner/destinations'
    );
    const imageUrls = uploadedImages.map((img) => img.url);

    const destination = await destinationService.appendDestinationImages(req.params.id, imageUrls);

    res.status(200).json({
      success: true,
      message: 'Destination images uploaded successfully',
      data: destination,
    });
  } catch (err) {
    await cleanupTempFiles(req.files);
    next(err);
  }
};

module.exports = {
  getAllDestinations,
  getDestinationById,
  createDestination,
  updateDestination,
  deleteDestination,
  uploadDestinationImages,
};
