import jwt from 'jsonwebtoken';
import { config } from '../config.js';
export function signAuthToken(user) {
    if (!config.jwtSecret) {
        throw new Error('JWT_SECRET is not configured');
    }
    return jwt.sign({
        sub: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
    }, config.jwtSecret, { expiresIn: '7d' });
}
export function requireAuth(req, res, next) {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
        res.status(401).json({ error: 'Authentication required' });
        return;
    }
    const token = header.slice('Bearer '.length).trim();
    if (!token) {
        res.status(401).json({ error: 'Invalid authorization header' });
        return;
    }
    try {
        const payload = jwt.verify(token, config.jwtSecret);
        req.user = {
            id: payload.sub,
            email: payload.email,
            fullName: payload.fullName,
            role: payload.role ?? 'user',
        };
        next();
    }
    catch {
        res.status(401).json({ error: 'Invalid or expired session token' });
    }
}
