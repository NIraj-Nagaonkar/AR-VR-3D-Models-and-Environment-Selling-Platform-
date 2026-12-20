const mongoose = require("mongoose");
const { logger } = require("./logger");

const connectDB = async () => {
  try {
    const conn = await mongoose.connect(process.env.MONGO_URI);

    logger.info({ host: conn.connection.host, database: conn.connection.name }, "MongoDB connected");
  } catch (error) {
    logger.fatal({ err: error }, "MongoDB connection failed");
    process.exit(1);
  }
};

module.exports = connectDB;