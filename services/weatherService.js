const axiosInstance = require('../config/axios');
const { AppError } = require('../middleware/errorMiddleware');

const WMO_WEATHER_CODES = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  56: 'Light freezing drizzle',
  57: 'Dense freezing drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  66: 'Light freezing rain',
  67: 'Heavy freezing rain',
  71: 'Slight snow fall',
  73: 'Moderate snow fall',
  75: 'Heavy snow fall',
  77: 'Snow grains',
  80: 'Slight rain showers',
  81: 'Moderate rain showers',
  82: 'Violent rain showers',
  85: 'Slight snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with slight hail',
  99: 'Thunderstorm with heavy hail',
};

const getWeatherCondition = (code) => {
  if (code === undefined || code === null) {
    return 'Unknown';
  }
  return WMO_WEATHER_CODES[code] || 'Unknown';
};

const handleExternalApiError = (err, serviceLabel) => {
  if (err instanceof AppError) {
    throw err;
  }

  if (err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT') {
    throw new AppError(`${serviceLabel} request timed out. Please try again later.`, 504);
  }

  if (err.response) {
    throw new AppError(
      `${serviceLabel} returned an error response. Please try again later.`,
      502
    );
  }

  if (err.request) {
    throw new AppError(`Unable to reach ${serviceLabel}. Please try again later.`, 503);
  }

  throw new AppError(`Unexpected error communicating with ${serviceLabel}.`, 502);
};

const getWeatherByCity = async (city) => {
  if (!city || typeof city !== 'string' || !city.trim()) {
    throw new AppError('Query parameter "city" is required and must be a valid string.', 400);
  }

  const trimmedCity = city.trim();
  const geocodingUrl =
    process.env.WEATHER_GEOCODING_URL || 'https://geocoding-api.open-meteo.com/v1/search';
  const forecastUrl =
    process.env.WEATHER_FORECAST_URL || 'https://api.open-meteo.com/v1/forecast';

  let geoResponse;
  try {
    geoResponse = await axiosInstance.get(geocodingUrl, {
      params: {
        name: trimmedCity,
        count: 1,
        language: 'en',
        format: 'json',
      },
    });
  } catch (err) {
    handleExternalApiError(err, 'Geocoding service');
  }

  const results = geoResponse.data && geoResponse.data.results;
  if (!Array.isArray(results) || results.length === 0) {
    throw new AppError(`Destination "${trimmedCity}" not found in geocoding service.`, 404);
  }

  const location = results[0];
  const { name, country, latitude, longitude } = location;

  if (typeof latitude !== 'number' || typeof longitude !== 'number') {
    throw new AppError('Geocoding service returned invalid coordinates.', 502);
  }

  let weatherResponse;
  try {
    weatherResponse = await axiosInstance.get(forecastUrl, {
      params: {
        latitude,
        longitude,
        current: 'temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code',
      },
    });
  } catch (err) {
    handleExternalApiError(err, 'Weather service');
  }

  const current = weatherResponse.data && weatherResponse.data.current;
  if (!current) {
    throw new AppError('Weather service returned incomplete weather data.', 502);
  }

  return {
    location: {
      name,
      country: country || 'Unknown',
    },
    current: {
      temperature_2m: current.temperature_2m,
      relative_humidity_2m: current.relative_humidity_2m,
      wind_speed_10m: current.wind_speed_10m,
      weather_code: current.weather_code,
      condition: getWeatherCondition(current.weather_code),
    },
  };
};

module.exports = {
  getWeatherByCity,
  getWeatherCondition,
};
