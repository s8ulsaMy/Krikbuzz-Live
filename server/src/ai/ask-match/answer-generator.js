import {
  ANSWER_TEMPLATE_JSON_SCHEMA,
  answerTemplateSchema,
  validateAndRenderAnswerTemplate,
} from './ask-match.schema.js';
import {
  ANSWER_TEMPLATE_SYSTEM_INSTRUCTION,
  buildAnswerTemplateInput,
} from './ask-match.prompt.js';

export const UNSUPPORTED_ANSWER =
  "I can't answer that from the available match data. I can answer questions about the current score, batting, bowling, overs, boundaries, and extras.";

export function buildDeterministicAnswer(intent, facts) {
  if (intent === 'UNSUPPORTED') {
    return UNSUPPORTED_ANSWER;
  }

  if (!facts.hasInnings) {
    return 'No innings data is available for this match yet.';
  }

  if (!facts.hasDeliveries) {
    return 'No deliveries have been recorded in this innings yet.';
  }

  switch (intent) {
    case 'CURRENT_SCORE':
      return `${facts.battingTeam} are ${facts.runs}/${facts.wickets} in ${facts.overs} overs (run rate ${facts.runRate}).`;
    case 'CURRENT_WICKETS':
      return `${facts.battingTeam} have lost ${facts.wickets} wickets in ${facts.overs} overs.`;
    case 'CURRENT_OVERS':
      return `${facts.overs} overs have been bowled in innings ${facts.inningsNumber}.`;
    case 'CURRENT_RUN_RATE':
      return `The current run rate is ${facts.runRate} runs per over (${facts.runs}/${facts.wickets} in ${facts.overs} overs).`;
    case 'TOP_SCORER':
      if (!facts['topScorer.name']) {
        return 'No batter runs have been recorded in this innings yet.';
      }
      return `The top scorer is ${facts['topScorer.name']} with ${facts['topScorer.runs']} runs.`;
    case 'TOP_WICKET_TAKER':
      if (!facts['topWicketTaker.name']) {
        return 'No bowler wickets have been recorded in this innings yet.';
      }
      return `The top wicket-taker is ${facts['topWicketTaker.name']} with ${facts['topWicketTaker.wickets']} wickets.`;
    case 'RUNS_IN_OVER':
      if (!facts.overFound) {
        return 'The requested over has not been bowled in this innings yet.';
      }
      return `${facts.overRuns} runs were scored in over ${facts.overNumber} (${facts.overStatus}).`;
    case 'LAST_OVER_RUNS':
      if (!facts.hasCompletedOver) {
        return 'No completed over is available in this innings yet.';
      }
      return `${facts.lastOverRuns} runs were scored in the last completed over (over ${facts.lastOverNumber}).`;
    case 'BOUNDARIES':
      return `There have been ${facts.totalBoundaries} boundaries in this innings: ${facts.fours} fours and ${facts.sixes} sixes.`;
    case 'EXTRAS':
      return `Total extras are ${facts.totalExtras} (wides: ${facts.wides}, no-balls: ${facts.noBalls}, byes: ${facts.byes}, leg-byes: ${facts.legByes}).`;
    default:
      return UNSUPPORTED_ANSWER;
  }
}

function getAvailableFactKeys(intent, facts) {
  const candidateMap = {
    CURRENT_SCORE: ['battingTeam', 'runs', 'wickets', 'overs', 'runRate'],
    CURRENT_WICKETS: ['battingTeam', 'wickets', 'overs'],
    CURRENT_OVERS: ['overs', 'inningsNumber'],
    CURRENT_RUN_RATE: ['runRate', 'runs', 'wickets', 'overs'],
    TOP_SCORER: ['topScorer.name', 'topScorer.runs'],
    TOP_WICKET_TAKER: ['topWicketTaker.name', 'topWicketTaker.wickets'],
    RUNS_IN_OVER: ['overNumber', 'overRuns', 'overStatus'],
    LAST_OVER_RUNS: ['lastOverNumber', 'lastOverRuns'],
    BOUNDARIES: ['totalBoundaries', 'fours', 'sixes'],
    EXTRAS: ['totalExtras', 'wides', 'noBalls', 'byes', 'legByes'],
  };

  return (candidateMap[intent] || []).filter(
    (k) => facts[k] !== null && facts[k] !== undefined
  );
}

export function createAnswerGenerator({ provider, logger } = {}) {
  const generate = async ({ question, intent, facts }) => {
    const deterministicFallback = buildDeterministicAnswer(intent, facts);

    if (intent === 'UNSUPPORTED' || !facts.hasInnings || !facts.hasDeliveries) {
      return deterministicFallback;
    }

    const availableKeys = getAvailableFactKeys(intent, facts);
    if (availableKeys.length === 0 || !provider || !provider.isConfigured?.()) {
      return deterministicFallback;
    }

    try {
      const raw = await provider.generateStructuredJson({
        systemInstruction: ANSWER_TEMPLATE_SYSTEM_INSTRUCTION,
        input: buildAnswerTemplateInput({ question, intent, availableKeys }),
        schema: ANSWER_TEMPLATE_JSON_SCHEMA,
      });

      const parsed = answerTemplateSchema.safeParse(raw);
      if (!parsed.success) {
        return deterministicFallback;
      }

      return validateAndRenderAnswerTemplate(parsed.data.answerTemplate, facts);
    } catch (err) {
      logger?.warn('Answer template validation/generation failed; using deterministic answer', {
        message: err.message,
      });
      return deterministicFallback;
    }
  };

  return { generate };
}
