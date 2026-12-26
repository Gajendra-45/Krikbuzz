import bcrypt from 'bcryptjs';
import { userRepository } from '../repositories/userRepository.js';
import { signAuthToken } from '../middleware/auth.js';
import { AppError } from '../utils/errors.js';
import { wsHub } from '../websocket/wsServer.js';

export const authController = {
  async signup(req, res) {
    const { name, email, password } = req.validatedBody;
    const existing = await userRepository.findByEmail(email);
    if (existing) {
      throw new AppError('An account with this email already exists', 409, 'EMAIL_EXISTS');
    }

    const passwordHash = await bcrypt.hash(password, 12);
    // CRITICAL SECURITY: Public signup ALWAYS assigns role 'fan'. Never trust client role.
    const user = await userRepository.create({
      name,
      email,
      passwordHash,
      role: 'fan',
    });

    const token = signAuthToken(user);
    return res.status(201).json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  },

  async login(req, res) {
    const { email, password } = req.validatedBody;
    const user = await userRepository.findByEmail(email);
    if (!user) {
      throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }

    const passwordMatches = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatches) {
      throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }

    const token = signAuthToken(user);
    return res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  },

  async me(req, res) {
    const user = await userRepository.findById(req.user.id);
    if (!user) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }
    return res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        createdAt: user.created_at,
      },
    });
  },

  async issueWsTicket(req, res) {
    const ticket = wsHub.issueTicket(req.user);
    return res.json({ ticket, expiresInSeconds: 30 });
  },
};
