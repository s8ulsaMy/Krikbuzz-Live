import {
  controlMatchSimulation,
  getMatchBallsSince,
  listMatches,
} from '../services/match.service.js';
import { BadRequestError } from '../utils/errors.js';
import { ballsQuerySchema, simulateBodySchema } from '../validators/match.validator.js';

export async function getMatchesController(_req, res, next) {
  try {
    const matches = await listMatches();
    return res.status(200).json({ matches });
  } catch (err) {
    return next(err);
  }
}

export async function getMatchBallsController(req, res, next) {
  try {
    const rawSince = req.query.since === undefined ? undefined : String(req.query.since);
    const parsed = ballsQuerySchema.safeParse({ since: rawSince });
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => i.message).join('; ');
      throw new BadRequestError(msg);
    }

    const result = await getMatchBallsSince(req.params.id, parsed.data.since);
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

export async function simulateMatchController(req, res, next) {
  try {
    const parsed = simulateBodySchema.safeParse(req.body);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => i.message).join('; ');
      throw new BadRequestError(msg);
    }

    const result = await controlMatchSimulation(req.params.id, parsed.data.action);
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}
