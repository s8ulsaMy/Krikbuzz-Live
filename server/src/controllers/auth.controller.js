import { loginSchema, signupSchema } from '../validators/auth.validator.js';
import * as authService from '../services/auth.service.js';
import { BadRequestError } from '../utils/errors.js';

function validateBody(schema, body) {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`)
      .join('; ');
    throw new BadRequestError(details);
  }
  return parsed.data;
}

export async function signupController(req, res, next) {
  try {
    const input = validateBody(signupSchema, req.body);
    const result = await authService.signup(input);
    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
}

export async function loginController(req, res, next) {
  try {
    const input = validateBody(loginSchema, req.body);
    const result = await authService.login(input);
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

export async function meController(req, res) {
  return res.status(200).json({ user: req.user });
}
