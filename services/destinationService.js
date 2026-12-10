const mongoose = require('mongoose');
const Destination = require('../models/Destination');
const { VALID_CATEGORIES } = require('../models/Destination');
const { AppError } = require('../middleware/errorMiddleware');

const SORT_FIELD_MAP = {
  name: 'name',
  estimatedBudget: 'estimatedBudget',
  budget: 'estimatedBudget',
  createdAt: 'createdAt',
};

const ALLOWED_STATUS = new Set(['active', 'inactive']);

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const parseNumericParam = (rawValue, paramName, { integer = false, min = null, max = null } = {}) => {
  if (rawValue === undefined || rawValue === null || rawValue === '') {
    return undefined;
  }

  const num = Number(rawValue);
  if (!Number.isFinite(num)) {
    throw new AppError(`Query parameter "${paramName}" must be a valid number.`, 400);
  }
  if (integer && !Number.isInteger(num)) {
    throw new AppError(`Query parameter "${paramName}" must be an integer.`, 400);
  }
  if (min !== null && num < min) {
    throw new AppError(`Query parameter "${paramName}" must be at least ${min}.`, 400);
  }
  if (max !== null && num > max) {
    throw new AppError(`Query parameter "${paramName}" cannot exceed ${max}.`, 400);
  }
  return num;
};

const ensureValidObjectId = (id, label = 'destination') => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(`Invalid ${label} ID format.`, 400);
  }
};

const pickDestinationFields = (body, isUpdate = false) => {
  const allowedFields = [
    'name',
    'country',
    'state',
    'description',
    'category',
    'estimatedBudget',
    'bestSeason',
    'latitude',
    'longitude',
    'status',
  ];

  const payload = {};
  for (const field of allowedFields) {
    if (Object.prototype.hasOwnProperty.call(body, field) && body[field] !== undefined) {
      payload[field] = body[field];
    }
  }

  if (isUpdate && Object.keys(payload).length === 0) {
    throw new AppError('Please provide at least one valid field to update.', 400);
  }

  return payload;
};

const listDestinations = async (queryParams = {}) => {
  const page = parseNumericParam(queryParams.page, 'page', { integer: true, min: 1 }) ?? 1;
  const limit = parseNumericParam(queryParams.limit, 'limit', { integer: true, min: 1, max: 100 }) ?? 10;
  const minBudget = parseNumericParam(queryParams.minBudget, 'minBudget', { min: 0 });
  const maxBudget = parseNumericParam(queryParams.maxBudget, 'maxBudget', { min: 0 });

  if (minBudget !== undefined && maxBudget !== undefined && minBudget > maxBudget) {
    throw new AppError('minBudget cannot be greater than maxBudget.', 400);
  }

  const filter = {};

  if (queryParams.status !== undefined && queryParams.status !== '') {
    const status = String(queryParams.status).trim().toLowerCase();
    if (!ALLOWED_STATUS.has(status)) {
      throw new AppError('Query parameter "status" must be either active or inactive.', 400);
    }
    filter.status = status;
  } else {
    filter.status = 'active';
  }

  if (queryParams.category !== undefined && queryParams.category !== '') {
    const category = String(queryParams.category).trim().toLowerCase();
    if (!VALID_CATEGORIES.includes(category)) {
      throw new AppError(
        `Invalid category. Allowed values: ${VALID_CATEGORIES.join(', ')}.`,
        400
      );
    }
    filter.category = category;
  }

  if (queryParams.country !== undefined && queryParams.country !== '') {
    const country = String(queryParams.country).trim();
    filter.country = new RegExp(`^${escapeRegex(country)}$`, 'i');
  }

  if (minBudget !== undefined || maxBudget !== undefined) {
    filter.estimatedBudget = {};
    if (minBudget !== undefined) {
      filter.estimatedBudget.$gte = minBudget;
    }
    if (maxBudget !== undefined) {
      filter.estimatedBudget.$lte = maxBudget;
    }
  }

  if (queryParams.search !== undefined && queryParams.search !== '') {
    const searchStr = String(queryParams.search).trim();
    const searchRegex = new RegExp(escapeRegex(searchStr), 'i');
    filter.$or = [{ name: searchRegex }, { country: searchRegex }];
  }

  let sortField = 'createdAt';
  if (queryParams.sortBy !== undefined && queryParams.sortBy !== '') {
    const requestedSort = String(queryParams.sortBy).trim();
    if (!Object.prototype.hasOwnProperty.call(SORT_FIELD_MAP, requestedSort)) {
      throw new AppError(
        `Invalid sortBy field. Allowed fields: ${Object.keys(SORT_FIELD_MAP).join(', ')}.`,
        400
      );
    }
    sortField = SORT_FIELD_MAP[requestedSort];
  }

  let sortOrder = -1;
  if (queryParams.order !== undefined && queryParams.order !== '') {
    const orderStr = String(queryParams.order).trim().toLowerCase();
    if (orderStr !== 'asc' && orderStr !== 'desc') {
      throw new AppError('Query parameter "order" must be either "asc" or "desc".', 400);
    }
    sortOrder = orderStr === 'asc' ? 1 : -1;
  }

  const skip = (page - 1) * limit;

  const [destinations, total] = await Promise.all([
    Destination.find(filter)
      .sort({ [sortField]: sortOrder })
      .skip(skip)
      .limit(limit),
    Destination.countDocuments(filter),
  ]);

  const totalPages = Math.ceil(total / limit) || 1;

  return {
    destinations,
    pagination: {
      total,
      page,
      limit,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    },
  };
};

const getDestinationById = async (id) => {
  ensureValidObjectId(id, 'destination');
  const destination = await Destination.findById(id);
  if (!destination) {
    throw new AppError('Destination not found.', 404);
  }
  return destination;
};

const createDestination = async (body) => {
  const payload = pickDestinationFields(body, false);
  return Destination.create(payload);
};

const updateDestination = async (id, body) => {
  ensureValidObjectId(id, 'destination');
  const payload = pickDestinationFields(body, true);

  const destination = await Destination.findByIdAndUpdate(id, payload, {
    new: true,
    runValidators: true,
  });

  if (!destination) {
    throw new AppError('Destination not found.', 404);
  }

  return destination;
};

const deleteDestination = async (id) => {
  ensureValidObjectId(id, 'destination');
  const destination = await Destination.findByIdAndDelete(id);
  if (!destination) {
    throw new AppError('Destination not found.', 404);
  }
  return destination;
};

const appendDestinationImages = async (id, imageUrls) => {
  ensureValidObjectId(id, 'destination');
  const destination = await Destination.findByIdAndUpdate(
    id,
    { $push: { images: { $each: imageUrls } } },
    { new: true, runValidators: true }
  );

  if (!destination) {
    throw new AppError('Destination not found.', 404);
  }

  return destination;
};

module.exports = {
  listDestinations,
  getDestinationById,
  createDestination,
  updateDestination,
  deleteDestination,
  appendDestinationImages,
};
