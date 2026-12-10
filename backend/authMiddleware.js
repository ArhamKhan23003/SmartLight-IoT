const jwt = require('jsonwebtoken');

function authenticateToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    const parts = authHeader?.split(' ');

    if (!parts || parts.length !== 2 ||
        parts[0] !== 'Bearer' || !parts[1]) {
        return res.status(401).json({
            success: false,
            message: 'Access token required'
        });
    }

    const token = parts[1];

    jwt.verify(
        token,
        process.env.JWT_SECRET,
        { algorithms: ['HS256'] },
        (err, user) => {
            if (err) {
                return res.status(401).json({
                    success: false,
                    message: 'Invalid or expired token'
                });
            }

            req.user = user;
            next();
        }
    );
}

module.exports = authenticateToken;