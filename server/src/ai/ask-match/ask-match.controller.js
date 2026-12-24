import { BadRequestError } from '../../utils/errors.js';
import { askMatchSchema } from './ask-match.validator.js';

export function createAskMatchController(askMatchService) {
  const askMatch = async (req, res, next) => {
    try {
      const parsed = askMatchSchema.safeParse(req.body);
      if (!parsed.success) {
        const details = parsed.error.issues
          .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`)
          .join('; ');
        throw new BadRequestError(details);
      }

      const rateLimitKey = req.auth?.userId || req.ip || 'anonymous';
      const result = await askMatchService.ask({
        matchId: req.params.id,
        question: parsed.data.question,
        rateLimitKey,
      });

      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  };

  return { askMatch };
}
