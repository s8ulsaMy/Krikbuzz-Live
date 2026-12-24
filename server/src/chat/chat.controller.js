import { BadRequestError } from '../utils/errors.js';
import { chatHistoryQuerySchema, createChatSchema } from './chat.validator.js';

export function createChatController(chatService) {
  const postChat = async (req, res, next) => {
    try {
      const parsed = createChatSchema.safeParse(req.body);
      if (!parsed.success) {
        const details = parsed.error.issues
          .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`)
          .join('; ');
        throw new BadRequestError(details);
      }

      const result = await chatService.postMessage({
        matchId: req.params.id,
        userId: req.auth.userId,
        text: parsed.data.text,
      });

      return res.status(201).json(result);
    } catch (err) {
      return next(err);
    }
  };

  const getChatHistory = async (req, res, next) => {
    try {
      const parsed = chatHistoryQuerySchema.safeParse({
        cursor: req.query.cursor === undefined ? undefined : String(req.query.cursor),
        limit: req.query.limit === undefined ? undefined : String(req.query.limit),
      });
      if (!parsed.success) {
        const details = parsed.error.issues
          .map((issue) => `${issue.path.join('.') || 'query'}: ${issue.message}`)
          .join('; ');
        throw new BadRequestError(details);
      }

      const result = await chatService.getHistory({
        matchId: req.params.id,
        cursor: parsed.data.cursor,
        limit: parsed.data.limit,
      });

      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  };

  return {
    postChat,
    getChatHistory,
  };
}
