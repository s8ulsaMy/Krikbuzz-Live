import { connectDatabase, disconnectDatabase } from '../src/config/prisma.js';

const DEMO_TEAMS = [
  {
    id: 'team_demo_ind',
    name: 'India (Demo)',
    shortName: 'IND',
    code: 'IND',
    players: [
      { id: 'ind_demo_01', name: 'Aarav Sharma (Demo)', battingOrder: 1, role: 'BATTER' },
      { id: 'ind_demo_02', name: 'Vihaan Nair (Demo)', battingOrder: 2, role: 'BATTER' },
      { id: 'ind_demo_03', name: 'Rohan Verma (Demo)', battingOrder: 3, role: 'BATTER' },
      { id: 'ind_demo_04', name: 'Kabir Iyer (Demo)', battingOrder: 4, role: 'WICKET_KEEPER' },
      { id: 'ind_demo_05', name: 'Arjun Patel (Demo)', battingOrder: 5, role: 'ALL_ROUNDER' },
      { id: 'ind_demo_06', name: 'Devansh Rao (Demo)', battingOrder: 6, role: 'ALL_ROUNDER' },
      { id: 'ind_demo_07', name: 'Nikhil Joshi (Demo)', battingOrder: 7, role: 'ALL_ROUNDER' },
      { id: 'ind_demo_08', name: 'Siddharth Kulkarni (Demo)', battingOrder: 8, role: 'BOWLER' },
      { id: 'ind_demo_09', name: 'Pranav Menon (Demo)', battingOrder: 9, role: 'BOWLER' },
      { id: 'ind_demo_10', name: 'Karan Thakur (Demo)', battingOrder: 10, role: 'BOWLER' },
      { id: 'ind_demo_11', name: 'Ishaan Deshmukh (Demo)', battingOrder: 11, role: 'BOWLER' },
    ],
  },
  {
    id: 'team_demo_aus',
    name: 'Australia (Demo)',
    shortName: 'AUS',
    code: 'AUS',
    players: [
      { id: 'aus_demo_01', name: 'Liam Carter (Demo)', battingOrder: 1, role: 'BATTER' },
      { id: 'aus_demo_02', name: 'Noah Bennett (Demo)', battingOrder: 2, role: 'BATTER' },
      { id: 'aus_demo_03', name: 'Ethan Cooper (Demo)', battingOrder: 3, role: 'BATTER' },
      { id: 'aus_demo_04', name: 'Mason Brooks (Demo)', battingOrder: 4, role: 'WICKET_KEEPER' },
      { id: 'aus_demo_05', name: 'Lucas Hayes (Demo)', battingOrder: 5, role: 'ALL_ROUNDER' },
      { id: 'aus_demo_06', name: 'Jack Foster (Demo)', battingOrder: 6, role: 'ALL_ROUNDER' },
      { id: 'aus_demo_07', name: 'Owen Mitchell (Demo)', battingOrder: 7, role: 'ALL_ROUNDER' },
      { id: 'aus_demo_08', name: 'Oliver Grant (Demo)', battingOrder: 8, role: 'BOWLER' },
      { id: 'aus_demo_09', name: 'Henry Ward (Demo)', battingOrder: 9, role: 'BOWLER' },
      { id: 'aus_demo_10', name: 'Caleb Price (Demo)', battingOrder: 10, role: 'BOWLER' },
      { id: 'aus_demo_11', name: 'Dylan Turner (Demo)', battingOrder: 11, role: 'BOWLER' },
    ],
  },
];

export async function seedDemoData() {
  const prisma = await connectDatabase();

  for (const teamData of DEMO_TEAMS) {
    const team = await prisma.team.upsert({
      where: { code: teamData.code },
      update: {
        name: teamData.name,
        shortName: teamData.shortName,
      },
      create: {
        id: teamData.id,
        name: teamData.name,
        shortName: teamData.shortName,
        code: teamData.code,
      },
    });

    for (const playerData of teamData.players) {
      await prisma.player.upsert({
        where: {
          teamId_battingOrder: {
            teamId: team.id,
            battingOrder: playerData.battingOrder,
          },
        },
        update: {
          name: playerData.name,
          role: playerData.role,
        },
        create: {
          id: playerData.id,
          name: playerData.name,
          teamId: team.id,
          battingOrder: playerData.battingOrder,
          role: playerData.role,
        },
      });
    }
  }

  const india = await prisma.team.findUniqueOrThrow({ where: { code: 'IND' } });
  const australia = await prisma.team.findUniqueOrThrow({ where: { code: 'AUS' } });

  const indiaPlayers = await prisma.player.findMany({
    where: { teamId: india.id },
    orderBy: { battingOrder: 'asc' },
  });
  const australiaPlayers = await prisma.player.findMany({
    where: { teamId: australia.id },
    orderBy: { battingOrder: 'asc' },
  });

  const demoMatch = await prisma.match.upsert({
    where: { id: 'demo' },
    update: {},
    create: {
      id: 'demo',
      title: 'India vs Australia — Simulated Demo Match',
      homeTeamId: india.id,
      awayTeamId: australia.id,
      status: 'LIVE',
      currentInnings: 1,
      lastBallSeq: 0,
    },
  });

  const firstInnings = await prisma.innings.upsert({
    where: {
      matchId_inningsNumber: {
        matchId: demoMatch.id,
        inningsNumber: 1,
      },
    },
    update: {},
    create: {
      id: 'demo_innings_1',
      matchId: demoMatch.id,
      inningsNumber: 1,
      battingTeamId: india.id,
      bowlingTeamId: australia.id,
      status: 'IN_PROGRESS',
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      strikerId: indiaPlayers[0].id,
      nonStrikerId: indiaPlayers[1].id,
      currentBowlerId: australiaPlayers[10].id,
      nextBatterOrder: 3,
      startedAt: new Date(),
    },
  });

  await prisma.matchOver.upsert({
    where: {
      inningsId_overNumber: {
        inningsId: firstInnings.id,
        overNumber: 1,
      },
    },
    update: {},
    create: {
      id: 'demo_innings_1_over_1',
      matchId: demoMatch.id,
      inningsId: firstInnings.id,
      overNumber: 1,
      status: 'OPEN',
      totalRuns: 0,
      legalBalls: 0,
    },
  });

  return {
    matchId: demoMatch.id,
    inningsId: firstInnings.id,
  };
}

const isDirectExecution = process.argv[1]?.endsWith('seed.js');
if (isDirectExecution) {
  try {
    const result = await seedDemoData();
    console.log('Seeded demo match successfully:', result);
  } catch (err) {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  } finally {
    await disconnectDatabase();
  }
}
