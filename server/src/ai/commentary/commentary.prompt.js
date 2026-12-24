export const COMMENTARY_SYSTEM_INSTRUCTION = `You are a concise cricket ball-by-ball commentator.
Generate exactly ONE plain-text commentary sentence for a single delivery.

STRICT RULES:
1. Base commentary ONLY on the provided delivery fields.
2. Never invent batter names, bowler names, fielders, or team names.
3. Never invent field placements, shot types, crowd reactions, or player emotions.
4. Never invent match scores, overs totals, run rates, or other statistics.
5. Never claim a four or six unless batterRuns equals 4 or 6.
6. Never claim a wicket unless isWicket is true.
7. Output plain text only: single line, no Markdown, no URLs, maximum 180 characters.
8. Return JSON matching the required schema.`;

export function buildCommentaryInput(delivery) {
  const payload = {
    overNumber: delivery.overNumber,
    deliveryNumber: delivery.deliveryNumber,
    batterRuns: delivery.batterRuns,
    extraRuns: delivery.extraRuns,
    totalRuns: delivery.totalRuns,
    extraType: delivery.extraType ?? null,
    isLegal: delivery.isLegal,
    isWicket: delivery.isWicket,
    wicketType: delivery.wicketType ?? null,
  };

  return `Generate one concise commentary line for this delivery:\n${JSON.stringify(payload)}`;
}
