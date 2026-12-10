# Travel & Trip Planner REST API

A complete Express + MongoDB/Mongoose REST API for discovering travel destinations, managing personal trips and daily itineraries, uploading profile and destination images via Multer + Cloudinary, and retrieving live weather forecasts using the Open-Meteo APIs via Axios.

## Features

- **MVC + Service Architecture**: Clean separation of routes, controllers, services, models, config, and middleware.
- **JWT Authentication & Role-Based Authorization**: `admin` and `customer` roles with `bcryptjs` password hashing and `Authorization: Bearer <token>` protection.
- **Destination Management**: Admin CRUD, Multer + Cloudinary multi-image uploads, MongoDB indexing, and public listing with pagination, filtering (`category`, `country`, `minBudget`, `maxBudget`), searching (`search`), and allow-listed sorting (`sortBy`, `order`).
- **Trip & Itinerary Management**: Customer trip creation bound strictly to the authenticated user, Mongoose `populate()` for user and destination references, strict ownership checks, trip date validation, and daily itinerary CRUD with date/day-number validation.
- **External Weather Integration**: Open-Meteo geocoding + forecast integration via Axios with configurable timeouts and sanitized error handling.
- **Centralized Error Handling**: Consistent JSON error responses for validation, ObjectId cast errors, duplicate keys, JWT failures, Multer upload limits, and upstream API errors.

---

## Project Structure

```text
travel-planner-api/
├── config/
│   ├── axios.js
│   ├── cloudinary.js
│   └── db.js
├── controllers/
│   ├── authController.js
│   ├── destinationController.js
│   ├── tripController.js
│   └── weatherController.js
├── middleware/
│   ├── authMiddleware.js
│   ├── errorMiddleware.js
│   ├── roleMiddleware.js
│   └── uploadMiddleware.js
├── models/
│   ├── Destination.js
│   ├── Trip.js
│   └── User.js
├── routes/
│   ├── authRoutes.js
│   ├── destinationRoutes.js
│   ├── tripRoutes.js
│   └── weatherRoutes.js
├── services/
│   ├── cloudinaryService.js
│   ├── destinationService.js
│   └── weatherService.js
├── uploads/
├── .env
├── .env.example
├── .gitignore
├── app.js
├── package.json
├── postman_collection.json
├── README.md
├── seed.js
└── server.js
```

---

## Installation & Setup

### 1. Prerequisites
- Node.js (v18+ recommended)
- MongoDB (local instance or MongoDB Atlas URI)
- Cloudinary account (for image upload endpoints)

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
Copy `.env.example` to `.env` and fill in your credentials:
```env
PORT=5000
NODE_ENV=development
MONGO_URI=mongodb://127.0.0.1:27017/travel_planner_db
JWT_SECRET=your_super_secret_jwt_key
JWT_EXPIRES_IN=7d
CLOUDINARY_CLOUD_NAME=your_cloudinary_cloud_name
CLOUDINARY_API_KEY=your_cloudinary_api_key
CLOUDINARY_API_SECRET=your_cloudinary_api_secret
WEATHER_GEOCODING_URL=https://geocoding-api.open-meteo.com/v1/search
WEATHER_FORECAST_URL=https://api.open-meteo.com/v1/forecast
AXIOS_TIMEOUT=5000
```

### 4. Seed an Admin User (Optional)
Public registration creates `customer` accounts only. To create an `admin` account, run:
```powershell
# PowerShell
$env:ADMIN_EMAIL="admin@example.com"; $env:ADMIN_PASSWORD="StrongPassword123"; npm run seed
```
```bash
# Bash
ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD=StrongPassword123 npm run seed
```

### 5. Run the Server
```bash
# Development (with nodemon)
npm run dev

# Production
npm start
```

### 6. Run Tests
```bash
npm test
```

---

## API Documentation

Base URL: `http://localhost:5000`

### Authentication & Profile

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Public | Register a new customer |
| `POST` | `/api/auth/login` | Public | Login and receive JWT |
| `GET` | `/api/profile` | Authenticated | Get current user profile |
| `PUT` | `/api/profile` | Authenticated | Update name, email, or password |
| `POST` | `/api/profile/image` | Authenticated | Upload profile image (`image` form-data) |

### Destinations

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/destinations` | Public | List destinations with pagination, filters, search, and sort |
| `GET` | `/api/destinations/:id` | Public | Get destination details |
| `POST` | `/api/destinations` | Admin | Create a new destination |
| `PUT` | `/api/destinations/:id` | Admin | Update a destination |
| `DELETE` | `/api/destinations/:id` | Admin | Delete a destination |
| `POST` | `/api/destinations/:id/images` | Admin | Upload up to 5 images (`images` form-data) |

**Supported Query Parameters for `GET /api/destinations`:**
- `page` (integer >= 1, default `1`)
- `limit` (integer 1–100, default `10`)
- `category` (`beach`, `mountain`, `historical`, `adventure`, `city`)
- `country` (case-insensitive match)
- `minBudget` / `maxBudget` (non-negative numbers)
- `search` (case-insensitive partial match on `name` or `country`)
- `sortBy` (allow-listed: `name`, `estimatedBudget`, `budget`, `createdAt`)
- `order` (`asc` or `desc`)

### Trips & Itineraries

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/trips` | Customer | Create a trip for the authenticated customer |
| `GET` | `/api/trips` | Customer / Admin | Get own trips (or all trips for admin) |
| `GET` | `/api/trips/:id` | Owner / Admin | Get populated trip details |
| `PUT` | `/api/trips/:id` | Owner / Admin | Update trip details |
| `DELETE` | `/api/trips/:id` | Owner / Admin | Delete a trip |
| `POST` | `/api/trips/:id/itinerary` | Owner / Admin | Add an itinerary item |
| `PUT` | `/api/trips/:id/itinerary/:itemId` | Owner / Admin | Update an itinerary item |
| `DELETE` | `/api/trips/:id/itinerary/:itemId` | Owner / Admin | Delete an itinerary item |

**Itinerary Item Payload Example:**
```json
{
  "day": 1,
  "date": "2026-12-10",
  "title": "Visit Tiger Hill",
  "description": "Visit the sunrise viewpoint",
  "notes": "Leave early in the morning"
}
```

### Weather

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/weather?city=Darjeeling` | Authenticated | Fetch geocoded current weather via Open-Meteo |

**Example Weather Response:**
```json
{
  "success": true,
  "message": "Weather fetched successfully",
  "data": {
    "location": {
      "name": "Darjeeling",
      "country": "India"
    },
    "current": {
      "temperature_2m": 18.5,
      "relative_humidity_2m": 65,
      "wind_speed_10m": 8.2,
      "weather_code": 2,
      "condition": "Partly cloudy"
    }
  }
}
```

---

## Postman Collection

Import `postman_collection.json` into Postman. Collection variables automatically capture `customerToken`, `secondCustomerToken`, `adminToken`, `destinationId`, `tripId`, and `itemId` as you run requests in sequence.
