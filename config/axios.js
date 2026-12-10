const axios = require('axios');

const DEFAULT_TIMEOUT_MS = 5000;
const parsedTimeout = Number(process.env.AXIOS_TIMEOUT);
const timeout = Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : DEFAULT_TIMEOUT_MS;

const axiosInstance = axios.create({
  timeout,
  headers: {
    Accept: 'application/json',
  },
});

module.exports = axiosInstance;
