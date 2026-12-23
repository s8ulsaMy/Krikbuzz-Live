import {
  getMatchLeaderboard,
  submitPrediction,
} from '../predictions/prediction.service.js';
import { createPredictionSchema } from '../predictions/prediction.validator.js';
import { BadRequestError } from '../utils/errors.js';

export async function createPredictionController(req, res, next) {
  try {
    const parsed = createPredictionSchema.safeParse(req.body);
    if (!parsed.success) {
      const details = parsed.error.issues
        .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`)
        .join('; ');
      throw new BadRequestError(details);
    }

    const result = await submitPrediction({
      userId: req.auth.userId,
      matchId: req.params.id,
      innings: parsed.data.innings,
      over: parsed.data.over,
      bucket: parsed.data.bucket,
    });

    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
}

export async function getLeaderboardController(req, res, next) {
  try {
    const result = await getMatchLeaderboard(req.params.id);
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}
