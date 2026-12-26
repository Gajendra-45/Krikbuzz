import { z } from 'zod';

export const signupSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  email: z.string().trim().toLowerCase().email('Please provide a valid email'),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Please provide a valid email'),
  password: z.string().min(1, 'Password is required'),
});

export const predictionSchema = z.object({
  innings: z.coerce.number().int().min(1).max(2),
  over: z.coerce.number().int().min(1).max(50),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

export const chatSchema = z.object({
  text: z.string().trim().min(1, 'Message cannot be empty').max(500, 'Message cannot exceed 500 characters'),
});

export const askSchema = z.object({
  question: z.string().trim().min(2, 'Question is too short').max(300, 'Question cannot exceed 300 characters'),
});

export const simulateSchema = z.object({
  action: z.enum(['step', 'start', 'stop', 'restart', 'status']).optional().default('step'),
  intervalMs: z.coerce.number().int().min(500).max(30000).optional(),
}).optional().default({ action: 'step' });

export function validateBody(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({
        error: 'Validation failed',
        details: result.error.issues.map((i) => ({
          field: i.path.join('.'),
          message: i.message,
        })),
      });
    }
    req.validatedBody = result.data;
    return next();
  };
}
