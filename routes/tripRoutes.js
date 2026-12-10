const express = require('express');
const {
  createTrip,
  getTrips,
  getTripById,
  updateTrip,
  deleteTrip,
  addItineraryItem,
  updateItineraryItem,
  deleteItineraryItem,
} = require('../controllers/tripController');
const { protect } = require('../middleware/authMiddleware');
const { authorizeRoles } = require('../middleware/roleMiddleware');

const router = express.Router();

// All trip and itinerary routes require authentication
router.use(protect);

router.post('/', authorizeRoles('customer'), createTrip);
router.get('/', authorizeRoles('customer', 'admin'), getTrips);

// Owner (or admin) routes
router.get('/:id', getTripById);
router.put('/:id', updateTrip);
router.delete('/:id', deleteTrip);

// Itinerary management routes (Owner or admin)
router.post('/:id/itinerary', addItineraryItem);
router.put('/:id/itinerary/:itemId', updateItineraryItem);
router.delete('/:id/itinerary/:itemId', deleteItineraryItem);

module.exports = router;
