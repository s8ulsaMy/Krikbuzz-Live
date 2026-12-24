import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv } from '../../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../../src/config/prisma.js';
import { createServer } from '../../src/server.js';
import { recordSimulatedDelivery } from '../../src/services/ball.service.js';

describe('Phase 8 Integration: Grounded Ask the Match API', () => {
  let prisma;
  let serverInstance;
  let baseUrl;
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const matchId = `ask_test_${suffix}`;
  const emptyMatchId = `ask_empty_${suffix}`;
  let striker1Name;

  before(async () => {
    prisma = await connectDatabase();

    // Inject deterministic provider that tests both valid placeholder and invalid raw-number rejection
    const deterministicProvider = {
      isConfigured: () => true,
      generateStructuredJson: async ({ input }) => {
        if (input.includes('Classify this cricket match question')) {
          if (input.includes('Who is the top scorer')) {
            return { intent: 'TOP_SCORER', inningsNumber: null, overNumber: null };
          }
          if (input.includes('most wickets')) {
            return { intent: 'TOP_WICKET_TAKER', inningsNumber: null, overNumber: null };
          }
          if (input.includes('current score')) {
            return { intent: 'CURRENT_SCORE', inningsNumber: null, overNumber: null };
          }
          if (input.includes('extras')) {
            return { intent: 'EXTRAS', inningsNumber: null, overNumber: null };
          }
          if (input.includes('World Cup')) {
            return { intent: 'UNSUPPORTED', inningsNumber: null, overNumber: null };
          }
          return { intent: 'CURRENT_SCORE', inningsNumber: null, overNumber: null };
        }
        // Answer template: return raw number for EXTRAS to verify fallback rejects it!
        if (input.includes('Intent: EXTRAS')) {
          return { answerTemplate: 'There were 999 extras!' };
        }
        if (input.includes('Intent: TOP_SCORER')) {
          return { answerTemplate: '{{topScorer.name}} leads with {{topScorer.runs}} runs.' };
        }
        return { answerTemplate: '{{battingTeam}} are {{runs}}/{{wickets}} in {{overs}} overs.' };
      },
    };

    const config = parseEnv({
      ...process.env,
      NODE_ENV: 'test',
      PORT: '0',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'error',
      REDIS_ENABLED: 'false',
    });
    serverInstance = createServer(config, { aiProvider: deterministicProvider });
    const { port } = await serverInstance.start();
    baseUrl = `http://127.0.0.1:${port}`;

    const india = await prisma.team.findUniqueOrThrow({ where: { code: 'IND' } });
    const australia = await prisma.team.findUniqueOrThrow({ where: { code: 'AUS' } });
    const indPlayers = await prisma.player.findMany({
      where: { teamId: india.id },
      orderBy: { battingOrder: 'asc' },
    });
    const ausPlayers = await prisma.player.findMany({
      where: { teamId: australia.id },
      orderBy: { battingOrder: 'asc' },
    });
    striker1Name = indPlayers[0].name;

    for (const id of [matchId, emptyMatchId]) {
      await prisma.match.create({
        data: {
          id,
          title: `Ask Test ${id}`,
          homeTeamId: india.id,
          awayTeamId: australia.id,
          status: 'LIVE',
          currentInnings: 1,
          lastBallSeq: 0,
        },
      });
      const inn = await prisma.innings.create({
        data: {
          matchId: id,
          inningsNumber: 1,
          battingTeamId: india.id,
          bowlingTeamId: australia.id,
          status: 'IN_PROGRESS',
          strikerId: indPlayers[0].id,
          nonStrikerId: indPlayers[1].id,
          currentBowlerId: ausPlayers[10].id,
        },
      });
      await prisma.matchOver.create({
        data: { matchId: id, inningsId: inn.id, overNumber: 1, status: 'OPEN' },
      });
    }

    // Record 4 (batter 1), 1 wide, and 1 RUN_OUT (must not count as bowler wicket!)
    await recordSimulatedDelivery(matchId, {
      deliveryOverride: {
        batterRuns: 4,
        extraRuns: 0,
        totalRuns: 4,
        extraType: null,
        isLegal: true,
        isWicket: false,
      },
    });
    await recordSimulatedDelivery(matchId, {
      deliveryOverride: {
        batterRuns: 0,
        extraRuns: 1,
        totalRuns: 1,
        extraType: 'WIDE',
        isLegal: false,
        isWicket: false,
      },
    });
    await recordSimulatedDelivery(matchId, {
      deliveryOverride: {
        batterRuns: 0,
        extraRuns: 0,
        totalRuns: 0,
        extraType: null,
        isLegal: true,
        isWicket: true,
        wicketType: 'RUN_OUT',
        dismissedPlayerId: indPlayers[0].id,
      },
    });
  });

  after(async () => {
    for (const id of [matchId, emptyMatchId]) {
      await prisma.commentary.deleteMany({ where: { ball: { matchId: id } } });
      await prisma.outboxEvent.deleteMany({ where: { aggregateId: id } });
      await prisma.ball.deleteMany({ where: { matchId: id } });
      await prisma.matchOver.deleteMany({ where: { matchId: id } });
      await prisma.innings.deleteMany({ where: { matchId: id } });
      await prisma.match.deleteMany({ where: { id } });
    }
    await serverInstance.shutdown('test');
    await disconnectDatabase();
  });

  it('returns grounded answers, rejects raw LLM numbers via fallback, refuses unsupported, and handles 400/404/empty', async () => {
    // 400 invalid input
    assert.equal(
      (
        await fetch(`${baseUrl}/api/matches/${matchId}/ask`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question: '   ' }),
        })
      ).status,
      400
    );

    // 404 missing match
    assert.equal(
      (
        await fetch(`${baseUrl}/api/matches/missing-ask-match/ask`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question: 'What is the current score?' }),
        })
      ).status,
      404
    );

    // No deliveries yet
    const emptyRes = await fetch(`${baseUrl}/api/matches/${emptyMatchId}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'What is the current score?' }),
    });
    assert.equal(emptyRes.status, 200);
    assert.ok((await emptyRes.json()).answer.includes('No deliveries'));

    // Top scorer (4 runs by striker1)
    const topRes = await fetch(`${baseUrl}/api/matches/${matchId}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Who is the top scorer?' }),
    });
    assert.equal(topRes.status, 200);
    assert.equal((await topRes.json()).answer, `${striker1Name} leads with 4 runs.`);

    // Current score (5/1 in 0.2 overs)
    const scoreRes = await fetch(`${baseUrl}/api/matches/${matchId}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'What is the current score?' }),
    });
    assert.equal(scoreRes.status, 200);
    assert.ok((await scoreRes.json()).answer.includes('5/1 in 0.2 overs'));

    // Bowler wickets exclude RUN_OUT
    const wktRes = await fetch(`${baseUrl}/api/matches/${matchId}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Who has the most wickets?' }),
    });
    assert.equal(wktRes.status, 200);
    assert.ok((await wktRes.json()).answer.includes('No bowler wickets'));

    // Raw LLM number (999) rejected -> deterministic fallback shows actual 1 wide
    const extRes = await fetch(`${baseUrl}/api/matches/${matchId}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'How many extras?' }),
    });
    assert.equal(extRes.status, 200);
    const extBody = await extRes.json();
    assert.equal(extBody.answer.includes('999'), false);
    assert.ok(extBody.answer.includes('Total extras are 1'));

    // Unsupported question
    const unsupRes = await fetch(`${baseUrl}/api/matches/${matchId}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Who won the 2011 World Cup?' }),
    });
    assert.equal(unsupRes.status, 200);
    assert.ok((await unsupRes.json()).answer.includes("can't answer"));
  });
});
