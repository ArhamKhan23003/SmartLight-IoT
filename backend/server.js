
const express = require('express');
const cors = require('cors');
const db = require('./db');
const authRoutes = require('./auth');
const deviceRoutes = require('./devices');
const mqttClient = require('./mqttClient');
require('dotenv').config();

const app = express();

app.use(cors());
app.use(express.json());
app.use('/api/auth', authRoutes);
app.use('/api/devices', deviceRoutes);
console.log("AUTH ROUTER MOUNTED");

app.get('/', (req, res) => {
  res.send('SmartLight Backend is Running!');
});

app.get('/api/status', (req, res) => {
  res.json({
    success: true,
    message: 'SmartLight API is working',
    device: 'SmartLight ESP32',
    status: 'Not Connected'
  });
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, '0.0.0.0', () => {
  console.log(`SmartLight server running on port ${PORT}`);
});
