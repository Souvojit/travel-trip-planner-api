const weatherService = require('../services/weatherService');

const getWeather = async (req, res, next) => {
  try {
    const city = req.query.city || req.query.destination;
    const weatherData = await weatherService.getWeatherByCity(city);

    res.status(200).json({
      success: true,
      message: 'Weather fetched successfully',
      data: weatherData,
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getWeather,
};
