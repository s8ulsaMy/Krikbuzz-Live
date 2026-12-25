import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BallFeed } from '../components/balls/BallFeed.jsx';
import { Leaderboard } from '../components/leaderboard/Leaderboard.jsx';
import { PredictionPanel } from '../components/predictions/PredictionPanel.jsx';
import { LiveScoreboard } from '../components/scoreboard/LiveScoreboard.jsx';
import { AuthProvider } from '../context/AuthContext.jsx';

const SAMPLE_SCORECARD = {
  match: {
    id: 'demo',
    title: 'India vs Australia — Live Demo',
    status: 'LIVE',
    currentInnings: 1,
    lastBallSeq: 12,
    homeTeam: { id: 't1', name: 'India', shortName: 'IND', code: 'IND' },
    awayTeam: { id: 't2', name: 'Australia', shortName: 'AUS', code: 'AUS' },
  },
  innings: [
    {
      id: 'inn1',
      inningsNumber: 1,
      status: 'IN_PROGRESS',
      battingTeam: { id: 't1', name: 'India', shortName: 'IND' },
      bowlingTeam: { id: 't2', name: 'Australia', shortName: 'AUS' },
      runs: 24,
      wickets: 1,
      legalBalls: 12,
      overs: '2.0',
      runRate: 12.0,
      extras: { total: 2, wides: 1, noBalls: 1, byes: 0, legByes: 0 },
      fours: 3,
      sixes: 1,
      striker: { id: 'p1', name: 'Rohit Sharma' },
      nonStriker: { id: 'p3', name: 'Virat Kohli' },
      currentBowler: { id: 'p22', name: 'Mitchell Starc' },
      openOver: { id: 'ov3', overNumber: 3, status: 'OPEN' },
      inProgressOver: { id: 'ov2', overNumber: 2, status: 'IN_PROGRESS', legalBalls: 6, totalRuns: 10 },
      batting: [],
      didNotBat: [],
      bowling: [],
      fallOfWickets: [],
    },
  ],
};

describe('Scoreboard, BallFeed, Predictions & Leaderboard', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders LiveScoreboard with authoritative backend score, overs, run rate, and players', () => {
    render(<LiveScoreboard scorecard={SAMPLE_SCORECARD} connectionState="CONNECTED" />);
    expect(screen.getByTestId('scoreboard-score')).toHaveTextContent('24/1');
    expect(screen.getByTestId('scoreboard-overs')).toHaveTextContent('(2.0 ov)');
    expect(screen.getByTestId('scoreboard-runrate')).toHaveTextContent('12.00');
    expect(screen.getByText('Rohit Sharma')).toBeInTheDocument();
    expect(screen.getByText('Mitchell Starc')).toBeInTheDocument();
    expect(screen.getByTestId('ws-status')).toHaveTextContent('Live WS');
  });

  it('renders BallFeed ordered newest first with boundary and wicket badges', () => {
    const balls = [
      { id: 'b1', seq: 1, overNumber: 1, deliveryNumber: 1, legalBallNumber: 1, batterRuns: 4, extraRuns: 0, totalRuns: 4, isLegal: true, isWicket: false },
      { id: 'b2', seq: 2, overNumber: 1, deliveryNumber: 2, legalBallNumber: 2, batterRuns: 0, extraRuns: 0, totalRuns: 0, isLegal: true, isWicket: true, wicketType: 'BOWLED' },
    ];
    render(<BallFeed balls={balls} />);
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveAttribute('data-testid', 'ball-seq-2');
    expect(items[1]).toHaveAttribute('data-testid', 'ball-seq-1');
    expect(screen.getByLabelText('Wicket')).toHaveTextContent('W');
    expect(screen.getByLabelText('4 runs')).toHaveTextContent('4');
  });

  it('submits prediction for OPEN over and shows locked banner or backend 409 error', async () => {
    sessionStorage.setItem('krikbuzz:auth_token', 'fan-jwt');
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ user: { id: 'u1', name: 'Demo Fan', email: 'fan@example.com', role: 'fan' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            prediction: { id: 'pred1', matchId: 'demo', innings: 1, over: 3, bucket: '11+', points: 0, status: 'pending' },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        )
      );

    const user = userEvent.setup();
    render(
      <AuthProvider>
        <MemoryRouter>
          <PredictionPanel matchId="demo" scorecard={SAMPLE_SCORECARD} />
        </MemoryRouter>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /11\+/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /11\+/i }));
    await user.click(screen.getByRole('button', { name: /submit prediction for over 3/i }));

    await waitFor(() => {
      expect(screen.getByText(/locked prediction: over 3/i)).toBeInTheDocument();
    });
  });

  it('renders Leaderboard highlighting the current user', () => {
    const entries = [
      { rank: 1, userId: 'u1', name: 'Demo Fan', points: 23, correctPredictions: 2, completedPredictions: 3 },
      { rank: 2, userId: 'u2', name: 'Other Fan', points: 10, correctPredictions: 1, completedPredictions: 3 },
    ];
    render(<Leaderboard entries={entries} currentUserId="u1" />);
    expect(screen.getByText('Demo Fan')).toBeInTheDocument();
    expect(screen.getByText(/\(You\)/i)).toBeInTheDocument();
    expect(screen.getByText('23')).toBeInTheDocument();
  });
});
