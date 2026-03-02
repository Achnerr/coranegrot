const mongoose = require("mongoose");

async function connectMongo() {
  const uri = process.env.MONGODB_URI;
  const dbName = process.env.MONGODB_DB || "db_megastore_exam";

  await mongoose.connect(uri, { dbName });
  console.log(`MongoDB connected → ${dbName}`);
}

module.exports = connectMongo;
