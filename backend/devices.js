const express = require('express');
const db = require('./db');
const authenticateToken = require('./authMiddleware');
const mqttClient = require('./mqttClient');

const router = express.Router();

// Protect all device APIs
router.use(authenticateToken);

// Publish MQTT relay command
async function publishRelayCommand(deviceCode, relay) {
    if (!mqttClient.connected) {
        return false;
    }

    const topic = `smartlight/${deviceCode}/command`;

    const command = JSON.stringify({
        relay_number: relay.relay_number,
        mode: relay.mode,
        state: relay.state
    });

    return new Promise((resolve) => {
        mqttClient.publish(
            topic,
            command,
            {
                qos: 1,
                retain: false
            },
            (error) => {
                if (error) {
                    console.error(
                        'MQTT Publish Error:',
                        error.message
                    );

                    return resolve(false);
                }

                console.log('----------------------------');
                console.log('MQTT Command Published');
                console.log('Topic:', topic);
                console.log('Command:', command);
                console.log('----------------------------');

                resolve(true);
            }
        );
    });
}

// Get all devices belonging to logged-in user
router.get('/', async (req, res) => {
    try {
        const result = await db.query(
            `SELECT id, device_name, device_code,
                    status, created_at
             FROM devices
             WHERE user_id = $1
             ORDER BY id`,
            [req.user.userId]
        );

        res.json({
            success: true,
            devices: result.rows
        });

    } catch (error) {
        console.error('Get Devices Error:', error);

        res.status(500).json({
            success: false,
            message: 'Server error'
        });
    }
});

// Register a new device
router.post('/register', async (req, res) => {
    const { device_name, device_code } = req.body;

    if (
        typeof device_name !== 'string' ||
        typeof device_code !== 'string' ||
        !device_name.trim() ||
        !device_code.trim()
    ) {
        return res.status(400).json({
            success: false,
            message: 'Device name and code are required'
        });
    }

    if (!/^[A-Za-z0-9_-]{1,64}$/.test(device_code.trim())) {
        return res.status(400).json({
            success: false,
            message: 'Invalid device code'
        });
    }

    let client;

    try {
        client = await db.connect();

        await client.query('BEGIN');

        const result = await client.query(
            `INSERT INTO devices
             (device_name, device_code, user_id, status)
             VALUES ($1, $2, $3, $4)
             RETURNING *`,
            [
                device_name.trim(),
                device_code.trim(),
                req.user.userId,
                'offline'
            ]
        );

        const device = result.rows[0];

        // Create four relay records
        for (let i = 1; i <= 4; i++) {
            await client.query(
                `INSERT INTO relay_states
                 (device_id, relay_number, mode, state)
                 VALUES ($1, $2, $3, $4)`,
                [device.id, i, 'MANUAL', false]
            );
        }

        await client.query('COMMIT');

        res.status(201).json({
            success: true,
            message: 'Device registered successfully',
            device: device
        });

    } catch (error) {
        if (client) {
            await client.query('ROLLBACK');
        }

        if (error.code === '23505') {
            return res.status(409).json({
                success: false,
                message: 'Device code already registered'
            });
        }

        console.error('Device Registration Error:', error);

        res.status(500).json({
            success: false,
            message: 'Server error'
        });

    } finally {
        if (client) {
            client.release();
        }
    }
});

// Get specific device and its relay states
router.get('/:id', async (req, res) => {
    try {
        const deviceId = Number(req.params.id);

        if (!Number.isSafeInteger(deviceId) ||
            deviceId < 1 || deviceId > 2147483647) {
            return res.status(400).json({
                success: false,
                message: 'Invalid device ID'
            });
        }

        const deviceResult = await db.query(
            `SELECT id, device_name, device_code,
                    status, created_at
             FROM devices
             WHERE id = $1 AND user_id = $2`,
            [deviceId, req.user.userId]
        );

        if (deviceResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Device not found or access denied'
            });
        }

        const relayResult = await db.query(
            `SELECT relay_number, mode, state
             FROM relay_states
             WHERE device_id = $1
             ORDER BY relay_number`,
            [deviceId]
        );

        res.json({
            success: true,
            device: deviceResult.rows[0],
            relays: relayResult.rows
        });

    } catch (error) {
        console.error('Device Details Error:', error);

        res.status(500).json({
            success: false,
            message: 'Server error'
        });
    }
});

// Update individual relay mode
router.patch('/:id/relays/:number/mode', async (req, res) => {
    try {
        const deviceId = Number(req.params.id);
        const relayNumber = Number(req.params.number);
        const { mode } = req.body;

        if (!Number.isSafeInteger(deviceId) ||
            deviceId < 1 || deviceId > 2147483647 ||
            !Number.isInteger(relayNumber) ||
            relayNumber < 1 || relayNumber > 4) {
            return res.status(400).json({
                success: false,
                message: 'Invalid device ID or relay number'
            });
        }

        if (!['AUTO', 'MANUAL'].includes(mode)) {
            return res.status(400).json({
                success: false,
                message: 'Mode must be AUTO or MANUAL'
            });
        }

        const result = await db.query(
            `UPDATE relay_states AS r
             SET mode = $1
             FROM devices AS d
             WHERE r.device_id = d.id
             AND d.id = $2
             AND d.user_id = $3
             AND r.relay_number = $4
             RETURNING r.relay_number,
                       r.mode,
                       r.state,
                       d.device_code`,
            [mode, deviceId, req.user.userId, relayNumber]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Device or relay not found or access denied'
            });
        }

        const { device_code, ...relay } = result.rows[0];

        // Publish updated mode through MQTT
        const mqttPublished = await publishRelayCommand(
            device_code,
            relay
        );

        res.json({
            success: true,
            message: mqttPublished
                ? 'Relay mode saved and MQTT publish acknowledged'
                : 'Relay mode saved but MQTT publish failed',
            mqtt_published: mqttPublished,
            relay: relay
        });

    } catch (error) {
        console.error('Relay Mode Error:', error);

        res.status(500).json({
            success: false,
            message: 'Server error'
        });
    }
});

// Update individual relay ON/OFF state
router.patch('/:id/relays/:number/state', async (req, res) => {
    try {
        const deviceId = Number(req.params.id);
        const relayNumber = Number(req.params.number);
        const { state } = req.body;

        if (!Number.isSafeInteger(deviceId) ||
            deviceId < 1 || deviceId > 2147483647 ||
            !Number.isInteger(relayNumber) ||
            relayNumber < 1 || relayNumber > 4) {
            return res.status(400).json({
                success: false,
                message: 'Invalid device ID or relay number'
            });
        }

        if (typeof state !== 'boolean') {
            return res.status(400).json({
                success: false,
                message: 'State must be true or false'
            });
        }

        const result = await db.query(
            `UPDATE relay_states AS r
             SET state = $1
             FROM devices AS d
             WHERE r.device_id = d.id
             AND d.id = $2
             AND d.user_id = $3
             AND r.relay_number = $4
             AND r.mode = 'MANUAL'
             RETURNING r.relay_number,
                       r.mode,
                       r.state,
                       d.device_code`,
            [state, deviceId, req.user.userId, relayNumber]
        );

        if (result.rows.length === 0) {
            return res.status(409).json({
                success: false,
                message: 'Relay unavailable, access denied or AUTO mode active'
            });
        }

        const { device_code, ...relay } = result.rows[0];

        // Publish updated relay state through MQTT
        const mqttPublished = await publishRelayCommand(
            device_code,
            relay
        );

        res.json({
            success: true,
            message: mqttPublished
                ? 'Relay state saved and MQTT publish acknowledged'
                : 'Relay state saved but MQTT publish failed',
            mqtt_published: mqttPublished,
            relay: relay
        });

    } catch (error) {
        console.error('Relay State Error:', error);

        res.status(500).json({
            success: false,
            message: 'Server error'
        });
    }
});

module.exports = router;