const mqtt = require('mqtt');
const fs = require('fs');
const path = require('path');
const db = require('./db');

require('dotenv').config();

const options = {
    host: process.env.MQTT_HOST,
    port: Number(process.env.MQTT_PORT),
    protocol: 'mqtts',

    username: process.env.MQTT_USERNAME,
    password: process.env.MQTT_PASSWORD,

    clientId: 'smartlight_backend_server',

    ca: fs.readFileSync(
        path.resolve(__dirname, process.env.MQTT_CA_PATH)
    ),

    rejectUnauthorized: true,
    clean: true,
    reconnectPeriod: 5000,
    connectTimeout: 30000,
    keepalive: 60
};

const client = mqtt.connect(options);

// MQTT Connection
client.on('connect', () => {
    console.log('MQTT Broker Connected Successfully!');

    const topics = [
        'smartlight/+/state',
        'smartlight/+/status'
    ];

    client.subscribe(topics, { qos: 1 }, (error, granted) => {
        if (error) {
            console.error(
                'MQTT Subscription Error:',
                error.message
            );
            return;
        }

        granted.forEach((item) => {
            if (item.qos <= 2) {
                console.log('Subscribed to:', item.topic);
            } else {
                console.error(
                    'Subscription rejected:',
                    item.topic
                );
            }
        });
    });
});

// Connection Error
client.on('error', (error) => {
    console.error(
        'MQTT Connection Error:',
        error.message
    );
});

// Automatic Reconnection
client.on('reconnect', () => {
    console.log('Reconnecting to MQTT Broker...');
});

// Offline Event
client.on('offline', () => {
    console.log('MQTT Broker Offline');
});

// Receive and Process MQTT Messages
client.on('message', async (topic, message) => {
    console.log('----------------------------');
    console.log('MQTT Message Received');
    console.log('Topic:', topic);
    console.log('Message:', message.toString());

    try {
        const parts = topic.split('/');

        if (
            parts.length !== 3 ||
            parts[0] !== 'smartlight'
        ) {
            console.log('Invalid MQTT topic');
            return;
        }

        const deviceCode = parts[1];
        const messageType = parts[2];

        const data = JSON.parse(message.toString());

        if (
            !data ||
            typeof data !== 'object' ||
            Array.isArray(data)
        ) {
            console.log('Invalid MQTT message');
            return;
        }

        // Find Registered Device
        const deviceResult = await db.query(
            `SELECT id FROM devices
             WHERE device_code = $1`,
            [deviceCode]
        );

        if (deviceResult.rows.length === 0) {
            console.log('Unknown device:', deviceCode);
            return;
        }

        const deviceId = deviceResult.rows[0].id;

        // Update Relay State
        if (messageType === 'state') {
            const {
                relay_number,
                mode,
                state
            } = data;

            if (
                !Number.isInteger(relay_number) ||
                relay_number < 1 ||
                relay_number > 4 ||
                !['AUTO', 'MANUAL'].includes(mode) ||
                typeof state !== 'boolean'
            ) {
                console.log('Invalid relay data');
                return;
            }

            const result = await db.query(
                `UPDATE relay_states
                 SET state = $1
                 WHERE device_id = $2
                 AND relay_number = $3
                 AND mode = $4
                 RETURNING relay_number, mode, state`,
                [
                    state,
                    deviceId,
                    relay_number,
                    mode
                ]
            );

            if (result.rows.length === 0) {
                console.log(
                    'Relay not found or mode mismatch'
                );
                return;
            }

            console.log(
                'Relay State Updated in PostgreSQL!'
            );

            console.log(result.rows[0]);
        }

        // Update Device Online / Offline Status
        else if (messageType === 'status') {
            const { status } = data;

            if (!['online', 'offline'].includes(status)) {
                console.log('Invalid device status');
                return;
            }

            await db.query(
                `UPDATE devices
                 SET status = $1
                 WHERE id = $2`,
                [status, deviceId]
            );

            console.log(
                'Device Status Updated:',
                deviceCode,
                status
            );
        }

    } catch (error) {
        console.error(
            'MQTT Message Processing Error:',
            error.message
        );
    } finally {
        console.log('----------------------------');
    }
});

module.exports = client;