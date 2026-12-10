const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { AppError } = require('../middleware/errorMiddleware');
const cloudinaryService = require('../services/cloudinaryService');

const signToken = (user) => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new AppError('JWT_SECRET is not configured on the server.', 500);
  }
  return jwt.sign({ id: user._id, role: user.role }, secret, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });
};

const register = async (req, res, next) => {
  try {
    const { name, email, password } = req.body;

    if (!name || typeof name !== 'string' || !name.trim()) {
      return next(new AppError('Name is required.', 400));
    }
    if (!email || typeof email !== 'string' || !email.trim()) {
      return next(new AppError('Email is required.', 400));
    }
    if (!password || typeof password !== 'string' || password.length < 6) {
      return next(new AppError('Password is required and must be at least 6 characters.', 400));
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      return next(new AppError('An account with this email already exists.', 409));
    }

    // Never trust role, status, or user_id supplied by client during registration
    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password,
      role: 'customer',
      status: 'active',
    });

    const token = signToken(user);

    res.status(201).json({
      success: true,
      message: 'Customer registered successfully',
      data: {
        user,
        token,
      },
    });
  } catch (err) {
    next(err);
  }
};

const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (!email || typeof email !== 'string' || !password || typeof password !== 'string') {
      return next(new AppError('Please provide both email and password.', 400));
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail }).select('+password');

    if (!user || !(await user.comparePassword(password))) {
      return next(new AppError('Invalid email or password.', 401));
    }

    if (user.status !== 'active') {
      return next(new AppError('Your account is inactive. Please contact support.', 403));
    }

    const token = signToken(user);
    const safeUser = user.toJSON();

    res.status(200).json({
      success: true,
      message: 'Login successful',
      data: {
        user: safeUser,
        token,
      },
    });
  } catch (err) {
    next(err);
  }
};

const getProfile = async (req, res, next) => {
  try {
    res.status(200).json({
      success: true,
      message: 'Profile fetched successfully',
      data: req.user,
    });
  } catch (err) {
    next(err);
  }
};

const updateProfile = async (req, res, next) => {
  try {
    const { name, email, password } = req.body;
    const hasUpdates = name !== undefined || email !== undefined || password !== undefined;

    if (!hasUpdates) {
      return next(new AppError('Please provide at least one field (name, email, password) to update.', 400));
    }

    const user = await User.findById(req.user._id).select('+password');
    if (!user) {
      return next(new AppError('User not found.', 404));
    }

    if (name !== undefined) {
      if (typeof name !== 'string' || !name.trim()) {
        return next(new AppError('Name must be a non-empty string.', 400));
      }
      user.name = name.trim();
    }

    if (email !== undefined) {
      if (typeof email !== 'string' || !email.trim()) {
        return next(new AppError('Email must be a valid string.', 400));
      }
      const normalizedEmail = email.trim().toLowerCase();
      if (normalizedEmail !== user.email) {
        const duplicate = await User.findOne({ email: normalizedEmail, _id: { $ne: user._id } });
        if (duplicate) {
          return next(new AppError('An account with this email already exists.', 409));
        }
        user.email = normalizedEmail;
      }
    }

    if (password !== undefined) {
      if (typeof password !== 'string' || password.length < 6) {
        return next(new AppError('Password must be at least 6 characters.', 400));
      }
      user.password = password;
    }

    await user.save();

    res.status(200).json({
      success: true,
      message: 'Profile updated successfully',
      data: user.toJSON(),
    });
  } catch (err) {
    next(err);
  }
};

const uploadProfileImage = async (req, res, next) => {
  try {
    if (!req.file) {
      return next(new AppError('Please provide an image file to upload.', 400));
    }

    const uploaded = await cloudinaryService.uploadImage(req.file.path, 'travel-planner/profiles');

    const user = await User.findByIdAndUpdate(
      req.user._id,
      { profileImage: uploaded.url },
      { new: true, runValidators: true }
    );

    if (!user) {
      return next(new AppError('User not found.', 404));
    }

    res.status(200).json({
      success: true,
      message: 'Profile image uploaded successfully',
      data: user,
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  register,
  login,
  getProfile,
  updateProfile,
  uploadProfileImage,
};
