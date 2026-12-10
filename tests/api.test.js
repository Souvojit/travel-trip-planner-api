const test = require('node:test');
const assert = require('node:assert/strict');
const { mock } = test;
const fs = require('node:fs');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const http = require('node:http');
const EventEmitter = require('node:events');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'test_jwt_secret_key_for_unit_tests';
process.env.JWT_EXPIRES_IN = '1h';
process.env.CLOUDINARY_CLOUD_NAME = 'test_cloud';
process.env.CLOUDINARY_API_KEY = 'test_key';
process.env.CLOUDINARY_API_SECRET = 'test_secret';
process.env.NODE_ENV = 'test';

const app = require('../app');
const User = require('../models/User');
const Destination = require('../models/Destination');
const Trip = require('../models/Trip');
const cloudinary = require('../config/cloudinary');
const axiosInstance = require('../config/axios');

const makeId = () => new mongoose.Types.ObjectId();

const makeQueryChain = (resolvedValue) => {
  const chain = {
    sort: () => chain,
    skip: () => chain,
    limit: () => chain,
    populate: () => chain,
    select: () => chain,
    then: (resolve, reject) => Promise.resolve(resolvedValue).then(resolve, reject),
  };
  return chain;
};

/**
 * Dispatches an HTTP request directly through Express without binding a TCP port,
 * supporting JSON, FormData (multipart/form-data for Multer), headers, and query params.
 */
const injectRequest = async (urlPath, { method = 'GET', headers = {}, body } = {}) => {
  const reqInit = { method, headers: { ...headers } };
  if (body !== undefined && method !== 'GET' && method !== 'HEAD') {
    reqInit.body = body;
  }

  const webReq = new Request(`http://localhost${urlPath}`, reqInit);
  const rawBody =
    body !== undefined && method !== 'GET' && method !== 'HEAD'
      ? Buffer.from(await webReq.arrayBuffer())
      : null;

  const socket = new PassThrough();
  socket.remoteAddress = '127.0.0.1';
  const req = new http.IncomingMessage(socket);
  req.method = method.toUpperCase();
  req.url = urlPath;
  req.originalUrl = urlPath;
  req.headers = Object.fromEntries(webReq.headers.entries());
  if (rawBody) {
    req.headers['content-length'] = String(rawBody.length);
  }

  const res = new EventEmitter();
  res.statusCode = 200;
  res.headers = {};
  res.locals = {};
  const chunks = [];

  res.setHeader = (key, val) => {
    res.headers[key.toLowerCase()] = val;
  };
  res.getHeader = (key) => res.headers[key.toLowerCase()];
  res.getHeaders = () => res.headers;
  res.hasHeader = (key) => Object.prototype.hasOwnProperty.call(res.headers, key.toLowerCase());
  res.removeHeader = (key) => {
    delete res.headers[key.toLowerCase()];
  };
  res.writeHead = (code, hdrs = {}) => {
    res.statusCode = code;
    for (const [k, v] of Object.entries(hdrs)) {
      res.setHeader(k, v);
    }
    return res;
  };
  res.write = (chunk) => {
    if (chunk) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return true;
  };

  return new Promise((resolve, reject) => {
    res.end = (chunk) => {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      res.writableEnded = true;
      const text = Buffer.concat(chunks).toString('utf8');
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
      resolve({
        status: res.statusCode,
        headers: res.headers,
        text,
        json: async () => json,
      });
    };

    app.handle(req, res, (err) => {
      if (err) reject(err);
    });

    setImmediate(() => {
      if (rawBody) {
        req.push(rawBody);
      }
      req.complete = true;
      req.push(null);
    });
  });
};

test.afterEach(() => {
  mock.restoreAll();
});

test('Models & Indexes: User, Destination, and Trip schemas enforce requirements and indexes', async () => {
  const user = new User({
    name: 'Test User',
    email: 'test@example.com',
    password: 'password123',
  });
  await user.validate();
  assert.equal(user.role, 'customer');
  assert.equal(user.status, 'active');
  assert.equal(User.schema.path('password').options.select, false);

  const destIndexes = Destination.schema.indexes().map(([fields]) => Object.keys(fields)[0]);
  for (const field of ['name', 'country', 'category', 'estimatedBudget']) {
    assert.ok(destIndexes.includes(field), `Destination missing index on ${field}`);
  }

  const tripIndexes = Trip.schema.indexes().map(([fields]) => Object.keys(fields)[0]);
  for (const field of ['user_id', 'destination_id']) {
    assert.ok(tripIndexes.includes(field), `Trip missing index on ${field}`);
  }

  const invalidTrip = new Trip({
    user_id: makeId(),
    title: 'Invalid Date Trip',
    destination_id: makeId(),
    startDate: new Date('2026-12-15'),
    endDate: new Date('2026-12-10'),
    numberOfTravelers: 2,
    estimatedBudget: 10000,
  });
  await assert.rejects(() => invalidTrip.validate(), /End date must not be earlier than start date/);
});

test('Auth & Profile: register enforces customer role, login returns JWT, profile update & image upload work', async () => {
  const userId = makeId();
  let storedUser;

  mock.method(User, 'findOne', async (query) => {
    if (storedUser && query.email === storedUser.email) {
      const doc = new User(storedUser);
      doc._id = storedUser._id;
      return doc;
    }
    return null;
  });

  mock.method(User, 'create', async (data) => {
    const doc = new User(data);
    doc._id = userId;
    await doc.validate();
    doc.password = await bcrypt.hash(data.password, 4);
    storedUser = { ...doc.toObject(), _id: userId, password: doc.password };
    return doc;
  });

  // Attempt role escalation on register -> forced to customer
  const regRes = await injectRequest('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Alice',
      email: 'alice@example.com',
      password: 'password123',
      role: 'admin',
    }),
  });
  const regJson = await regRes.json();
  assert.equal(regRes.status, 201);
  assert.equal(regJson.data.user.role, 'customer');
  assert.equal(regJson.data.user.password, undefined);
  assert.ok(regJson.data.token);

  // Duplicate email -> 409
  const dupRes = await injectRequest('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Alice Again',
      email: 'alice@example.com',
      password: 'password123',
    }),
  });
  assert.equal(dupRes.status, 409);

  // Login
  const realUser = new User({
    _id: userId,
    name: 'Alice',
    email: 'alice@example.com',
    password: await bcrypt.hash('password123', 4),
    role: 'customer',
    status: 'active',
  });

  mock.restoreAll();
  mock.method(User, 'findOne', () => makeQueryChain(realUser));

  const loginRes = await injectRequest('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'alice@example.com', password: 'password123' }),
  });
  const loginJson = await loginRes.json();
  assert.equal(loginRes.status, 200);
  assert.equal(loginJson.data.user.password, undefined);
  const token = loginJson.data.token;
  assert.ok(token);

  const badLoginRes = await injectRequest('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'alice@example.com', password: 'wrongpassword' }),
  });
  assert.equal(badLoginRes.status, 401);

  // Profile GET, PUT, POST /image
  realUser.save = async () => realUser;
  mock.method(User, 'findById', () => makeQueryChain(realUser));

  const profileGetRes = await injectRequest('/api/profile', {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(profileGetRes.status, 200);
  assert.equal((await profileGetRes.json()).data.email, 'alice@example.com');

  const profilePutRes = await injectRequest('/api/profile', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ name: 'Alice Updated' }),
  });
  assert.equal(profilePutRes.status, 200);
  assert.equal((await profilePutRes.json()).data.name, 'Alice Updated');

  mock.method(cloudinary.uploader, 'upload', async () => ({
    secure_url: 'https://res.cloudinary.com/test_cloud/image/upload/v1/profile.png',
    public_id: 'travel-planner/profiles/profile',
  }));
  mock.method(User, 'findByIdAndUpdate', async (_id, update) => {
    realUser.profileImage = update.profileImage;
    return realUser;
  });

  const profileForm = new FormData();
  profileForm.append(
    'image',
    new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], { type: 'image/png' }),
    'avatar.png'
  );
  const profileImgRes = await injectRequest('/api/profile/image', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: profileForm,
  });
  const profileImgJson = await profileImgRes.json();
  assert.equal(profileImgRes.status, 200, JSON.stringify(profileImgJson));
  assert.equal(
    profileImgJson.data.profileImage,
    'https://res.cloudinary.com/test_cloud/image/upload/v1/profile.png'
  );
});

test('Destinations: role protection, CRUD, listing filters/search/sort allow-list, and image upload', async () => {
  const adminId = makeId();
  const customerId = makeId();
  const destId = makeId();

  const adminUser = new User({
    _id: adminId,
    name: 'Admin',
    email: 'admin@example.com',
    password: 'hash',
    role: 'admin',
    status: 'active',
  });
  const customerUser = new User({
    _id: customerId,
    name: 'Customer',
    email: 'cust@example.com',
    password: 'hash',
    role: 'customer',
    status: 'active',
  });

  const adminToken = jwt.sign({ id: adminId, role: 'admin' }, process.env.JWT_SECRET);
  const customerToken = jwt.sign({ id: customerId, role: 'customer' }, process.env.JWT_SECRET);

  mock.method(User, 'findById', async (id) => {
    if (String(id) === String(adminId)) return adminUser;
    if (String(id) === String(customerId)) return customerUser;
    return null;
  });

  // Customer cannot create destination -> 403
  const custCreateRes = await injectRequest('/api/destinations', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${customerToken}`,
    },
    body: JSON.stringify({
      name: 'Darjeeling',
      country: 'India',
      description: 'Hill station',
      category: 'mountain',
      estimatedBudget: 15000,
      latitude: 27.04,
      longitude: 88.26,
    }),
  });
  assert.equal(custCreateRes.status, 403);

  // Admin can create destination -> 201
  const createdDest = new Destination({
    _id: destId,
    name: 'Darjeeling',
    country: 'India',
    state: 'West Bengal',
    description: 'Hill station',
    category: 'mountain',
    estimatedBudget: 15000,
    latitude: 27.04,
    longitude: 88.26,
  });
  mock.method(Destination, 'create', async () => createdDest);

  const adminCreateRes = await injectRequest('/api/destinations', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      name: 'Darjeeling',
      country: 'India',
      state: 'West Bengal',
      description: 'Hill station',
      category: 'mountain',
      estimatedBudget: 15000,
      latitude: 27.04,
      longitude: 88.26,
    }),
  });
  assert.equal(adminCreateRes.status, 201);

  // Validation on query parameters & allow-listed sort
  assert.equal((await injectRequest('/api/destinations?sortBy=secretField')).status, 400);
  assert.equal((await injectRequest('/api/destinations?page=abc')).status, 400);
  assert.equal(
    (await injectRequest('/api/destinations?minBudget=20000&maxBudget=5000')).status,
    400
  );

  let capturedFilter;
  let capturedSort;
  mock.method(Destination, 'find', (filter) => {
    capturedFilter = filter;
    return {
      sort: (sortObj) => {
        capturedSort = sortObj;
        return makeQueryChain([createdDest]);
      },
    };
  });
  mock.method(Destination, 'countDocuments', async () => 1);

  const listRes = await injectRequest(
    '/api/destinations?page=1&limit=10&category=mountain&country=India&minBudget=5000&maxBudget=25000&search=Darjeeling&sortBy=estimatedBudget&order=asc'
  );
  const listJson = await listRes.json();
  assert.equal(listRes.status, 200);
  assert.equal(listJson.pagination.total, 1);
  assert.equal(capturedFilter.category, 'mountain');
  assert.equal(capturedFilter.estimatedBudget.$gte, 5000);
  assert.equal(capturedFilter.estimatedBudget.$lte, 25000);
  assert.ok(Array.isArray(capturedFilter.$or));
  assert.deepEqual(capturedSort, { estimatedBudget: 1 });

  // Get by ID, Update, Delete
  mock.method(Destination, 'findById', async (id) =>
    String(id) === String(destId) ? createdDest : null
  );
  assert.equal((await injectRequest(`/api/destinations/${destId}`)).status, 200);
  assert.equal((await injectRequest('/api/destinations/not-an-objectid')).status, 400);

  // Reject invalid file type -> 400
  const invalidForm = new FormData();
  invalidForm.append('images', new Blob(['not an image'], { type: 'text/plain' }), 'test.txt');
  const badUploadRes = await injectRequest(`/api/destinations/${destId}/images`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: invalidForm,
  });
  assert.equal(badUploadRes.status, 400);

  // Valid image upload -> 200 & temp cleanup
  mock.method(cloudinary.uploader, 'upload', async () => ({
    secure_url: 'https://res.cloudinary.com/test_cloud/image/upload/v1/darjeeling.png',
    public_id: 'travel-planner/destinations/darjeeling',
  }));
  mock.method(Destination, 'findByIdAndUpdate', async (_id, update) => {
    if (update.$push) {
      createdDest.images.push(...update.$push.images.$each);
    } else {
      Object.assign(createdDest, update);
    }
    return createdDest;
  });

  const validForm = new FormData();
  const pngHeader = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  validForm.append('images', new Blob([pngHeader], { type: 'image/png' }), 'darjeeling.png');
  const uploadRes = await injectRequest(`/api/destinations/${destId}/images`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: validForm,
  });
  const uploadJson = await uploadRes.json();
  assert.equal(uploadRes.status, 200, JSON.stringify(uploadJson));
  assert.equal(
    uploadJson.data.images[0],
    'https://res.cloudinary.com/test_cloud/image/upload/v1/darjeeling.png'
  );

  // Update & Delete destination
  const updateDestRes = await injectRequest(`/api/destinations/${destId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ estimatedBudget: 18000 }),
  });
  assert.equal(updateDestRes.status, 200);
  assert.equal((await updateDestRes.json()).data.estimatedBudget, 18000);

  mock.method(Destination, 'findByIdAndDelete', async () => createdDest);
  const delDestRes = await injectRequest(`/api/destinations/${destId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(delDestRes.status, 200);

  const leftover = fs
    .readdirSync(path.join(__dirname, '..', 'uploads'))
    .filter((f) => f !== '.gitkeep');
  assert.deepEqual(leftover, []);
});

test('Trips & Itineraries: enforces ownership, ignores client user_id, validates trip & itinerary dates', async () => {
  const ownerId = makeId();
  const otherId = makeId();
  const adminId = makeId();
  const destId = makeId();
  const tripId = makeId();

  const ownerUser = new User({
    _id: ownerId,
    name: 'Owner',
    email: 'owner@example.com',
    password: 'hash',
    role: 'customer',
    status: 'active',
  });
  const otherUser = new User({
    _id: otherId,
    name: 'Other',
    email: 'other@example.com',
    password: 'hash',
    role: 'customer',
    status: 'active',
  });
  const adminUser = new User({
    _id: adminId,
    name: 'Admin',
    email: 'admin@example.com',
    password: 'hash',
    role: 'admin',
    status: 'active',
  });

  const ownerToken = jwt.sign({ id: ownerId, role: 'customer' }, process.env.JWT_SECRET);
  const otherToken = jwt.sign({ id: otherId, role: 'customer' }, process.env.JWT_SECRET);
  const adminToken = jwt.sign({ id: adminId, role: 'admin' }, process.env.JWT_SECRET);

  mock.method(User, 'findById', async (id) => {
    if (String(id) === String(ownerId)) return ownerUser;
    if (String(id) === String(otherId)) return otherUser;
    if (String(id) === String(adminId)) return adminUser;
    return null;
  });

  const activeDest = new Destination({
    _id: destId,
    name: 'Darjeeling',
    country: 'India',
    description: 'Hill station',
    category: 'mountain',
    estimatedBudget: 15000,
    latitude: 27.04,
    longitude: 88.26,
    status: 'active',
  });

  mock.method(Destination, 'findById', async (id) =>
    String(id) === String(destId) ? activeDest : null
  );

  // Invalid destination -> 404
  const invalidDestTrip = await injectRequest('/api/trips', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${ownerToken}`,
    },
    body: JSON.stringify({
      title: 'Bad Dest Trip',
      destination_id: makeId(),
      startDate: '2026-12-10',
      endDate: '2026-12-12',
      numberOfTravelers: 2,
      estimatedBudget: 10000,
    }),
  });
  assert.equal(invalidDestTrip.status, 404);

  // Invalid trip dates -> 400
  const invalidDateTrip = await injectRequest('/api/trips', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${ownerToken}`,
    },
    body: JSON.stringify({
      title: 'Bad Date Trip',
      destination_id: destId,
      startDate: '2026-12-12',
      endDate: '2026-12-10',
      numberOfTravelers: 2,
      estimatedBudget: 10000,
    }),
  });
  assert.equal(invalidDateTrip.status, 400);

  // Valid trip creation ignores spoofed user_id
  let savedTrip;
  mock.method(Trip, 'create', async (data) => {
    savedTrip = new Trip({ ...data, _id: tripId });
    savedTrip.save = async () => savedTrip;
    savedTrip.deleteOne = async () => savedTrip;
    return savedTrip;
  });
  mock.method(Trip, 'findById', () => makeQueryChain(savedTrip));

  const createTripRes = await injectRequest('/api/trips', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${ownerToken}`,
    },
    body: JSON.stringify({
      user_id: otherId,
      title: 'Darjeeling Retreat',
      destination_id: destId,
      startDate: '2026-12-10',
      endDate: '2026-12-12',
      numberOfTravelers: 2,
      estimatedBudget: 18000,
    }),
  });
  const createTripJson = await createTripRes.json();
  assert.equal(createTripRes.status, 201);
  assert.equal(String(createTripJson.data.user_id), String(ownerId));

  // GET /api/trips filters by customer user_id, or all for admin
  let capturedTripFilter;
  mock.method(Trip, 'find', (filter) => {
    capturedTripFilter = filter;
    return makeQueryChain([savedTrip]);
  });
  await injectRequest('/api/trips', { headers: { Authorization: `Bearer ${ownerToken}` } });
  assert.equal(String(capturedTripFilter.user_id), String(ownerId));

  await injectRequest('/api/trips', { headers: { Authorization: `Bearer ${adminToken}` } });
  assert.deepEqual(capturedTripFilter, {});

  // Another customer cannot access trip -> 403
  assert.equal(
    (await injectRequest(`/api/trips/${tripId}`, { headers: { Authorization: `Bearer ${otherToken}` } }))
      .status,
    403
  );

  // Admin can access any trip -> 200
  assert.equal(
    (await injectRequest(`/api/trips/${tripId}`, { headers: { Authorization: `Bearer ${adminToken}` } }))
      .status,
    200
  );

  // Update trip
  const updateTripRes = await injectRequest(`/api/trips/${tripId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${ownerToken}`,
    },
    body: JSON.stringify({ status: 'ongoing' }),
  });
  assert.equal(updateTripRes.status, 200);
  assert.equal((await updateTripRes.json()).data.status, 'ongoing');

  // Add itinerary item outside trip dates -> 400
  assert.equal(
    (
      await injectRequest(`/api/trips/${tripId}/itinerary`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({
          day: 1,
          date: '2026-12-20',
          title: 'Late activity',
          description: 'Outside trip dates',
        }),
      })
    ).status,
    400
  );

  // Invalid day number -> 400
  assert.equal(
    (
      await injectRequest(`/api/trips/${tripId}/itinerary`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({
          day: 10,
          date: '2026-12-10',
          title: 'Wrong day',
          description: 'Day exceeds trip length',
        }),
      })
    ).status,
    400
  );

  // Valid itinerary add -> 201
  const addItemRes = await injectRequest(`/api/trips/${tripId}/itinerary`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${ownerToken}`,
    },
    body: JSON.stringify({
      day: 1,
      date: '2026-12-10',
      title: 'Visit Tiger Hill',
      description: 'Visit the sunrise viewpoint',
      notes: 'Leave early in the morning',
    }),
  });
  const addItemJson = await addItemRes.json();
  assert.equal(addItemRes.status, 201);
  const itemId = addItemJson.data.item._id;

  // Update itinerary item -> 200
  const updateItemRes = await injectRequest(`/api/trips/${tripId}/itinerary/${itemId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${ownerToken}`,
    },
    body: JSON.stringify({
      title: 'Visit Tiger Hill & Batasia Loop',
    }),
  });
  assert.equal(updateItemRes.status, 200);
  assert.equal((await updateItemRes.json()).data.item.title, 'Visit Tiger Hill & Batasia Loop');

  // Delete itinerary item -> 200
  const delItemRes = await injectRequest(`/api/trips/${tripId}/itinerary/${itemId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(delItemRes.status, 200);
  assert.equal((await delItemRes.json()).data.itinerary.length, 0);

  // Delete trip -> 200
  const delTripRes = await injectRequest(`/api/trips/${tripId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(delTripRes.status, 200);
});

test('Weather API & 404: returns formatted weather and sanitizes invalid city, timeouts, and upstream errors', async () => {
  const userId = makeId();
  const user = new User({
    _id: userId,
    name: 'Weather User',
    email: 'w@example.com',
    password: 'hash',
    role: 'customer',
    status: 'active',
  });
  const token = jwt.sign({ id: userId, role: 'customer' }, process.env.JWT_SECRET);

  mock.method(User, 'findById', async () => user);

  // Unauthenticated -> 401
  assert.equal((await injectRequest('/api/weather?city=Darjeeling')).status, 401);

  // Unknown route -> 404
  assert.equal((await injectRequest('/api/nonexistent-route')).status, 404);

  // Success case
  mock.method(axiosInstance, 'get', async (url) => {
    if (url.includes('geocoding')) {
      return {
        data: {
          results: [{ name: 'Darjeeling', country: 'India', latitude: 27.041, longitude: 88.2663 }],
        },
      };
    }
    return {
      data: {
        current: {
          temperature_2m: 18.5,
          relative_humidity_2m: 65,
          wind_speed_10m: 8.2,
          weather_code: 2,
        },
      },
    };
  });

  const okRes = await injectRequest('/api/weather?city=Darjeeling', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const okJson = await okRes.json();
  assert.equal(okRes.status, 200);
  assert.equal(okJson.data.location.name, 'Darjeeling');
  assert.equal(okJson.data.current.temperature_2m, 18.5);
  assert.equal(okJson.data.current.condition, 'Partly cloudy');

  // City not found -> 404
  mock.restoreAll();
  mock.method(User, 'findById', async () => user);
  mock.method(axiosInstance, 'get', async () => ({ data: { results: [] } }));
  assert.equal(
    (
      await injectRequest('/api/weather?city=NoSuchCityXYZ', {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).status,
    404
  );

  // Timeout -> 504 without exposing Axios internals
  mock.restoreAll();
  mock.method(User, 'findById', async () => user);
  mock.method(axiosInstance, 'get', async () => {
    const err = new Error('timeout of 5000ms exceeded');
    err.code = 'ECONNABORTED';
    throw err;
  });
  const timeoutRes = await injectRequest('/api/weather?city=Darjeeling', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const timeoutJson = await timeoutRes.json();
  assert.equal(timeoutRes.status, 504);
  assert.ok(!timeoutJson.message.includes('5000ms'));

  // Upstream 500 -> 502 without exposing upstream error string
  mock.restoreAll();
  mock.method(User, 'findById', async () => user);
  mock.method(axiosInstance, 'get', async () => {
    const err = new Error('Request failed with status code 500 internal secret detail');
    err.response = { status: 500, data: 'secret upstream trace' };
    throw err;
  });
  const upstreamErrRes = await injectRequest('/api/weather?city=Darjeeling', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const upstreamErrJson = await upstreamErrRes.json();
  assert.equal(upstreamErrRes.status, 502);
  assert.ok(!upstreamErrJson.message.includes('internal secret detail'));
});
