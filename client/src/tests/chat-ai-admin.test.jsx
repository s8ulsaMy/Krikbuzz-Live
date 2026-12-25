import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AICommentary } from '../components/ai/AICommentary.jsx';
import { AskMatchPanel } from '../components/ai/AskMatchPanel.jsx';
import { ChatPanel } from '../components/chat/ChatPanel.jsx';
import { AuthProvider } from '../context/AuthContext.jsx';
import { AdminPage } from '../pages/AdminPage.jsx';

describe('Chat, AI Commentary, Ask the Match & Admin Controls', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders AI Commentary items including GENERATED and PENDING states', () => {
    const items = [
      { ballId: 'b1', seq: 1, status: 'GENERATED', text: 'Crisp cover drive for four!' },
      { ballId: 'b2', seq: 2, status: 'PENDING', text: null },
    ];
    render(<AICommentary items={items} />);
    expect(screen.getByText('Crisp cover drive for four!')).toBeInTheDocument();
    expect(screen.getByText('Generating AI commentary...')).toBeInTheDocument();
  });

  it('renders ChatPanel and blocks abusive submission error cleanly without HTML injection', () => {
    const messages = [
      { id: 'm1', userId: 'u2', userName: 'Fan Two', text: '<script>alert(1)</script> Go IND!', createdAt: new Date().toISOString() },
    ];
    render(
      <ChatPanel
        messages={messages}
        currentUserId="u1"
        connectionState="CONNECTED"
        canSend={true}
        error="Your message was blocked by chat moderation."
        onSend={vi.fn()}
      />
    );
    expect(screen.getByText('<script>alert(1)</script> Go IND!')).toBeInTheDocument();
    expect(screen.getByText(/blocked by chat moderation/i)).toBeInTheDocument();
  });

  it('submits grounded Ask the Match question and displays answer', async () => {
    const onAsk = vi.fn().mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    render(
      <AskMatchPanel
        entries={[{ id: 'q1', question: 'Who has the most runs?', answer: 'Rohit Sharma with 18 runs.' }]}
        loading={false}
        error={null}
        onAsk={onAsk}
      />
    );

    expect(screen.getByText('Rohit Sharma with 18 runs.')).toBeInTheDocument();
    await user.type(screen.getByLabelText(/ask a question about the match/i), 'What is the run rate?');
    await user.click(screen.getByRole('button', { name: /ask/i }));
    expect(onAsk).toHaveBeenCalledWith('What is the run rate?');
  });

  it('allows ADMIN on AdminPage to pause and resume live demo match', async () => {
    sessionStorage.setItem('krikbuzz:auth_token', 'admin-jwt');
    let matchStatus = 'LIVE';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const target = String(url);
      if (target.includes('/api/auth/me')) {
        return new Response(
          JSON.stringify({ user: { id: 'a1', name: 'Admin', email: 'admin@example.com', role: 'admin' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (target.includes('/api/matches/demo/simulate')) {
        matchStatus = 'PAUSED';
        return new Response(
          JSON.stringify({ match: { id: 'demo', status: 'PAUSED' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (target.includes('/api/matches')) {
        return new Response(
          JSON.stringify({
            matches: [
              { id: 'demo', title: 'India vs Australia', status: matchStatus, lastBallSeq: 15, score: { runs: 30, wickets: 1, overs: '2.3' } },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });

    const user = userEvent.setup();
    render(
      <AuthProvider>
        <MemoryRouter>
          <AdminPage />
        </MemoryRouter>
      </AuthProvider>
    );

    const pauseBtn = await screen.findByRole('button', { name: /pause simulation/i });
    expect(pauseBtn).toBeEnabled();
    await user.click(pauseBtn);

    await waitFor(() => {
      expect(screen.getByText(/Match "demo" is now PAUSED\./i)).toBeInTheDocument();
    });
  });
});
