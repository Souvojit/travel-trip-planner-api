require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const User = require('./models/User');

const seedAdmin = async () => {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  const name = process.env.ADMIN_NAME || 'System Admin';

  if (!email || !password) {
    console.error(
      'Please set ADMIN_EMAIL and ADMIN_PASSWORD environment variables before running seed.'
    );
    process.exit(1);
  }

  try {
    await connectDB();

    const normalizedEmail = email.trim().toLowerCase();
    const existingAdmin = await User.findOne({ email: normalizedEmail });

    if (existingAdmin) {
      if (existingAdmin.role !== 'admin') {
        existingAdmin.role = 'admin';
        await existingAdmin.save();
        console.log(`Updated existing user (${normalizedEmail}) to admin role.`);
      } else {
        console.log(`Admin user (${normalizedEmail}) already exists.`);
      }
    } else {
      await User.create({
        name,
        email: normalizedEmail,
        password,
        role: 'admin',
        status: 'active',
      });
      console.log(`Created admin user (${normalizedEmail}).`);
    }
  } catch (err) {
    console.error('Failed to seed admin user:', err.message);
    process.exitCode = 1;
  } finally {
    await mongoose.connection.close();
  }
};

seedAdmin();
