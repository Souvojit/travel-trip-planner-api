const mongoose = require('mongoose');
const Trip = require('../models/Trip');
const { VALID_TRIP_STATUSES } = require('../models/Trip');
const Destination = require('../models/Destination');
const { AppError } = require('../middleware/errorMiddleware');

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const parseValidDate = (value, fieldName) => {
  if (value === undefined || value === null || value === '') {
    throw new AppError(`${fieldName} is required.`, 400);
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new AppError(`${fieldName} must be a valid date.`, 400);
  }
  return date;
};

const toUtcDayStart = (date) => {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
};

const getTripTotalDays = (startDate, endDate) => {
  const startDay = toUtcDayStart(new Date(startDate));
  const endDay = toUtcDayStart(new Date(endDate));
  return Math.floor((endDay - startDay) / MS_PER_DAY) + 1;
};

const validateItineraryItemAgainstTrip = (item, tripStartDate, tripEndDate) => {
  const { day, date, title, description, notes } = item;

  const parsedDay = Number(day);
  if (!Number.isInteger(parsedDay) || parsedDay < 1) {
    throw new AppError('Itinerary day number must be an integer greater than or equal to 1.', 400);
  }

  const totalDays = getTripTotalDays(tripStartDate, tripEndDate);
  if (parsedDay > totalDays) {
    throw new AppError(
      `Day number must be between 1 and ${totalDays} for the selected trip dates.`,
      400
    );
  }

  const parsedDate = parseValidDate(date, 'Itinerary activity date');
  const activityDay = toUtcDayStart(parsedDate);
  const startDay = toUtcDayStart(new Date(tripStartDate));
  const endDay = toUtcDayStart(new Date(tripEndDate));

  if (activityDay < startDay || activityDay > endDay) {
    throw new AppError(
      'Itinerary activity date must fall within the trip start and end dates.',
      400
    );
  }

  if (!title || typeof title !== 'string' || !title.trim()) {
    throw new AppError('Activity title is required.', 400);
  }
  if (!description || typeof description !== 'string' || !description.trim()) {
    throw new AppError('Activity description is required.', 400);
  }
  if (notes !== undefined && typeof notes !== 'string') {
    throw new AppError('Notes must be a string.', 400);
  }

  return {
    day: parsedDay,
    date: parsedDate,
    title: title.trim(),
    description: description.trim(),
    notes: notes !== undefined ? notes.trim() : '',
  };
};

const ensureValidObjectId = (id, label) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(`Invalid ${label} ID format.`, 400);
  }
};

const ensureTripAccess = (trip, user) => {
  if (!trip) {
    throw new AppError('Trip not found.', 404);
  }
  const ownerId = trip.user_id._id ? trip.user_id._id.toString() : trip.user_id.toString();
  if (user.role !== 'admin' && ownerId !== user._id.toString()) {
    throw new AppError('Access denied. You do not have permission to access this trip.', 403);
  }
};

const populateTripQuery = (query) => {
  return query
    .populate('destination_id', 'name country state category estimatedBudget images latitude longitude status')
    .populate('user_id', 'name email profileImage role');
};

const createTrip = async (req, res, next) => {
  try {
    const {
      title,
      destination_id,
      startDate,
      endDate,
      numberOfTravelers,
      estimatedBudget,
      itinerary,
      status,
    } = req.body;

    if (!title || typeof title !== 'string' || !title.trim()) {
      return next(new AppError('Trip title is required.', 400));
    }

    if (!destination_id || !mongoose.Types.ObjectId.isValid(destination_id)) {
      return next(new AppError('A valid destination_id is required.', 400));
    }

    const destination = await Destination.findById(destination_id);
    if (!destination) {
      return next(new AppError('Destination not found.', 404));
    }
    if (destination.status !== 'active') {
      return next(new AppError('Selected destination is currently inactive.', 400));
    }

    const parsedStartDate = parseValidDate(startDate, 'startDate');
    const parsedEndDate = parseValidDate(endDate, 'endDate');

    if (toUtcDayStart(parsedEndDate) < toUtcDayStart(parsedStartDate)) {
      return next(new AppError('End date must not be earlier than start date.', 400));
    }

    const parsedTravelers = Number(numberOfTravelers);
    if (!Number.isInteger(parsedTravelers) || parsedTravelers < 1) {
      return next(new AppError('numberOfTravelers must be an integer of at least 1.', 400));
    }

    const parsedBudget = Number(estimatedBudget);
    if (!Number.isFinite(parsedBudget) || parsedBudget < 0) {
      return next(new AppError('estimatedBudget must be a non-negative number.', 400));
    }

    if (status !== undefined && !VALID_TRIP_STATUSES.includes(status)) {
      return next(
        new AppError(`Invalid status. Allowed values: ${VALID_TRIP_STATUSES.join(', ')}.`, 400)
      );
    }

    let validatedItinerary = [];
    if (itinerary !== undefined) {
      if (!Array.isArray(itinerary)) {
        return next(new AppError('itinerary must be an array of daily activities.', 400));
      }
      validatedItinerary = itinerary.map((item) =>
        validateItineraryItemAgainstTrip(item, parsedStartDate, parsedEndDate)
      );
    }

    // Never trust user_id from client; always bind to authenticated user
    const createdTrip = await Trip.create({
      user_id: req.user._id,
      title: title.trim(),
      destination_id: destination._id,
      startDate: parsedStartDate,
      endDate: parsedEndDate,
      numberOfTravelers: parsedTravelers,
      estimatedBudget: parsedBudget,
      itinerary: validatedItinerary,
      status: status || 'planned',
    });

    const populatedTrip = await populateTripQuery(Trip.findById(createdTrip._id));

    res.status(201).json({
      success: true,
      message: 'Trip created successfully',
      data: populatedTrip,
    });
  } catch (err) {
    next(err);
  }
};

const getTrips = async (req, res, next) => {
  try {
    const filter = {};
    if (req.user.role !== 'admin') {
      filter.user_id = req.user._id;
    }

    const trips = await populateTripQuery(Trip.find(filter).sort({ createdAt: -1 }));

    res.status(200).json({
      success: true,
      message: 'Trips fetched successfully',
      count: trips.length,
      data: trips,
    });
  } catch (err) {
    next(err);
  }
};

const getTripById = async (req, res, next) => {
  try {
    ensureValidObjectId(req.params.id, 'trip');
    const trip = await populateTripQuery(Trip.findById(req.params.id));
    ensureTripAccess(trip, req.user);

    res.status(200).json({
      success: true,
      message: 'Trip details fetched successfully',
      data: trip,
    });
  } catch (err) {
    next(err);
  }
};

const updateTrip = async (req, res, next) => {
  try {
    ensureValidObjectId(req.params.id, 'trip');
    const trip = await Trip.findById(req.params.id);
    ensureTripAccess(trip, req.user);

    const {
      title,
      destination_id,
      startDate,
      endDate,
      numberOfTravelers,
      estimatedBudget,
      status,
    } = req.body;

    const hasUpdates =
      title !== undefined ||
      destination_id !== undefined ||
      startDate !== undefined ||
      endDate !== undefined ||
      numberOfTravelers !== undefined ||
      estimatedBudget !== undefined ||
      status !== undefined;

    if (!hasUpdates) {
      return next(new AppError('Please provide at least one valid field to update.', 400));
    }

    if (title !== undefined) {
      if (typeof title !== 'string' || !title.trim()) {
        return next(new AppError('Trip title must be a non-empty string.', 400));
      }
      trip.title = title.trim();
    }

    if (destination_id !== undefined) {
      if (!mongoose.Types.ObjectId.isValid(destination_id)) {
        return next(new AppError('Invalid destination_id format.', 400));
      }
      const destination = await Destination.findById(destination_id);
      if (!destination) {
        return next(new AppError('Destination not found.', 404));
      }
      if (destination.status !== 'active') {
        return next(new AppError('Selected destination is currently inactive.', 400));
      }
      trip.destination_id = destination._id;
    }

    const nextStartDate =
      startDate !== undefined ? parseValidDate(startDate, 'startDate') : trip.startDate;
    const nextEndDate =
      endDate !== undefined ? parseValidDate(endDate, 'endDate') : trip.endDate;

    if (toUtcDayStart(nextEndDate) < toUtcDayStart(nextStartDate)) {
      return next(new AppError('End date must not be earlier than start date.', 400));
    }

    if ((startDate !== undefined || endDate !== undefined) && trip.itinerary.length > 0) {
      for (const item of trip.itinerary) {
        validateItineraryItemAgainstTrip(item, nextStartDate, nextEndDate);
      }
    }

    trip.startDate = nextStartDate;
    trip.endDate = nextEndDate;

    if (numberOfTravelers !== undefined) {
      const parsedTravelers = Number(numberOfTravelers);
      if (!Number.isInteger(parsedTravelers) || parsedTravelers < 1) {
        return next(new AppError('numberOfTravelers must be an integer of at least 1.', 400));
      }
      trip.numberOfTravelers = parsedTravelers;
    }

    if (estimatedBudget !== undefined) {
      const parsedBudget = Number(estimatedBudget);
      if (!Number.isFinite(parsedBudget) || parsedBudget < 0) {
        return next(new AppError('estimatedBudget must be a non-negative number.', 400));
      }
      trip.estimatedBudget = parsedBudget;
    }

    if (status !== undefined) {
      if (!VALID_TRIP_STATUSES.includes(status)) {
        return next(
          new AppError(`Invalid status. Allowed values: ${VALID_TRIP_STATUSES.join(', ')}.`, 400)
        );
      }
      trip.status = status;
    }

    await trip.save();
    const populatedTrip = await populateTripQuery(Trip.findById(trip._id));

    res.status(200).json({
      success: true,
      message: 'Trip updated successfully',
      data: populatedTrip,
    });
  } catch (err) {
    next(err);
  }
};

const deleteTrip = async (req, res, next) => {
  try {
    ensureValidObjectId(req.params.id, 'trip');
    const trip = await Trip.findById(req.params.id);
    ensureTripAccess(trip, req.user);

    await trip.deleteOne();

    res.status(200).json({
      success: true,
      message: 'Trip deleted successfully',
      data: null,
    });
  } catch (err) {
    next(err);
  }
};

const addItineraryItem = async (req, res, next) => {
  try {
    ensureValidObjectId(req.params.id, 'trip');
    const trip = await Trip.findById(req.params.id);
    ensureTripAccess(trip, req.user);

    const validatedItem = validateItineraryItemAgainstTrip(
      req.body,
      trip.startDate,
      trip.endDate
    );

    trip.itinerary.push(validatedItem);
    await trip.save();

    const populatedTrip = await populateTripQuery(Trip.findById(trip._id));
    const addedItem = populatedTrip.itinerary[populatedTrip.itinerary.length - 1];

    res.status(201).json({
      success: true,
      message: 'Itinerary item added successfully',
      data: {
        item: addedItem,
        trip: populatedTrip,
      },
    });
  } catch (err) {
    next(err);
  }
};

const updateItineraryItem = async (req, res, next) => {
  try {
    ensureValidObjectId(req.params.id, 'trip');
    ensureValidObjectId(req.params.itemId, 'itinerary item');

    const trip = await Trip.findById(req.params.id);
    ensureTripAccess(trip, req.user);

    const item = trip.itinerary.id(req.params.itemId);
    if (!item) {
      return next(new AppError('Itinerary item not found.', 404));
    }

    const { day, date, title, description, notes } = req.body;
    const hasUpdates =
      day !== undefined ||
      date !== undefined ||
      title !== undefined ||
      description !== undefined ||
      notes !== undefined;

    if (!hasUpdates) {
      return next(new AppError('Please provide at least one valid field to update.', 400));
    }

    const candidate = {
      day: day !== undefined ? day : item.day,
      date: date !== undefined ? date : item.date,
      title: title !== undefined ? title : item.title,
      description: description !== undefined ? description : item.description,
      notes: notes !== undefined ? notes : item.notes,
    };

    const validatedItem = validateItineraryItemAgainstTrip(
      candidate,
      trip.startDate,
      trip.endDate
    );

    item.day = validatedItem.day;
    item.date = validatedItem.date;
    item.title = validatedItem.title;
    item.description = validatedItem.description;
    item.notes = validatedItem.notes;

    await trip.save();
    const populatedTrip = await populateTripQuery(Trip.findById(trip._id));

    res.status(200).json({
      success: true,
      message: 'Itinerary item updated successfully',
      data: {
        item: populatedTrip.itinerary.id(req.params.itemId),
        trip: populatedTrip,
      },
    });
  } catch (err) {
    next(err);
  }
};

const deleteItineraryItem = async (req, res, next) => {
  try {
    ensureValidObjectId(req.params.id, 'trip');
    ensureValidObjectId(req.params.itemId, 'itinerary item');

    const trip = await Trip.findById(req.params.id);
    ensureTripAccess(trip, req.user);

    const item = trip.itinerary.id(req.params.itemId);
    if (!item) {
      return next(new AppError('Itinerary item not found.', 404));
    }

    item.deleteOne();
    await trip.save();

    const populatedTrip = await populateTripQuery(Trip.findById(trip._id));

    res.status(200).json({
      success: true,
      message: 'Itinerary item deleted successfully',
      data: populatedTrip,
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  createTrip,
  getTrips,
  getTripById,
  updateTrip,
  deleteTrip,
  addItineraryItem,
  updateItineraryItem,
  deleteItineraryItem,
};
