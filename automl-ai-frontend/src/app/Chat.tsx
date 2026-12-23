import { useEffect, useLayoutEffect, useRef, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { modelName, STEPS, type StepId } from '../data/catalog';
import { useAssistant, type Message } from '../state/assistant';
import { withGaps } from '../state/selectors';
import { useWorkspace, type Workspace } from '../state/workspace';
import { announce } from '../ui/announce';
import { Icon } from '../ui/Icon';
import { Head, NeedData } from './parts';

function starters(s: Workspace, step: string): string[] {
  const gap = withGaps(s.columns)[0]?.name;
  const text = s.columns.find((c) => c.type === 'categorical')?.name;
  if (step === 'clean' && gap)
    return [`How should I fill the missing values in ${gap}?`, 'When is it better to drop rows?'];
  if (step === 'transform')
    return [text ? `How should I encode ${text}?` : 'Do my columns need scaling?', 'What does scaling change?'];
  if (step === 'train') return ['Which models suit this dataset?', 'How do I choose a test size?'];
  if (step === 'results' && s.results.length)
    return [`What does the F1 of ${modelName(s.results[0].model_type)} tell me?`, 'How could I improve these scores?'];
  return [
    'What should I check in this dataset first?',
    gap ? `Why might ${gap} have missing values?` : 'Which columns look most useful?',
  ];
}

/** Small and safe subset of Markdown: paragraphs, lists, code blocks, bold and inline code. No HTML is ever inserted. */
function Reply({ text }: { text: string }) {
  const inline = (s: string): ReactNode[] =>
    s
      .split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
      .map((p, i) =>
        p.startsWith('**') && p.length > 4 ? (
          <b key={i}>{p.slice(2, -2)}</b>
        ) : p.startsWith('`') && p.length > 2 ? (
          <code key={i}>{p.slice(1, -1)}</code>
        ) : (
          p
        ),
      );
  return text.split(/(```[\s\S]*?(?:```|$))/g).map((block, k) => {
    if (block.startsWith('```'))
      return (
        <pre key={k} tabIndex={0} role="region" aria-label="Code">
          <code>{block.replace(/^```\w*\n?/, '').replace(/```$/, '')}</code>
        </pre>
      );
    return block
      .split(/\n{2,}/)
      .filter((p) => p.trim())
      .map((p, i) => {
        const lines = p.trim().split('\n');
        const bullet = /^\s*(?:[-*•]|\d+\.)\s+/;
        if (lines.every((l) => bullet.test(l)))
          return (
            <ul key={`${k}-${i}`}>
              {lines.map((l, j) => (
                <li key={j}>{inline(l.replace(bullet, ''))}</li>
              ))}
            </ul>
          );
        return (
          <p key={`${k}-${i}`}>
            {lines.map((l, j) => (
              <span key={j}>
                {j > 0 && <br />}
                {inline(l.replace(/^#+\s*/, ''))}
              </span>
            ))}
          </p>
        );
      });
  });
}

function Entry({ m, onRetry }: { m: Message; onRetry: () => void }) {
  if (m.role === 'user')
    return (
      <li className="msg is-user">
        <p>
          <span className="vh">You: </span>
          {m.text}
        </p>
        {m.about && <small>About {m.about}</small>}
      </li>
    );
  return (
    <li className="msg is-bot">
      <span className="vh">Assistant:</span>
      {m.text && <Reply text={m.text} />}
      {m.status === 'waiting' && !m.text && <p className="muted">Thinking…</p>}
      {m.status === 'stopped' && <small>Stopped. This reply is not complete.</small>}
      {m.status === 'failed' && (
        <div className="fail">
          <Icon name="warn" />
          <span>{m.error}</span>
          <button type="button" className="btn is-sm" onClick={onRetry}>
            Try again
          </button>
        </div>
      )}
    </li>
  );
}

export function Chat({ step, onClose, full }: { step: string; onClose: () => void; full?: boolean }) {
  const ws = useWorkspace();
  const chat = useAssistant();
  const thread = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const last = chat.messages[chat.messages.length - 1];
  const waiting = last?.status === 'waiting';
  const about = ws.columns.find((c) => c.name === chat.about);

  useEffect(() => chat.belongTo(ws.sessionId), [chat, ws.sessionId]);
  useLayoutEffect(() => {
    if (pinned.current && thread.current) thread.current.scrollTop = thread.current.scrollHeight;
  }, [chat.messages.length, last?.text, last?.status]);
  const lastStatus = last?.role === 'bot' ? last.status : null;
  useEffect(() => {
    if (lastStatus === 'failed') announce('The assistant could not reply.');
    if (lastStatus === 'done') announce('The assistant replied.');
  }, [lastStatus]);

  const ask = (text: string, column = about) => {
    if (!ws.sessionId || waiting) return;
    pinned.current = true;
    void chat.ask({ sessionId: ws.sessionId, step, text, column, rows: ws.rows, target: ws.target });
  };
  const submit = (e?: FormEvent) => (e?.preventDefault(), ask(chat.draft));
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    submit();
  };
  const off = !waiting && !chat.draft.trim();
  return (
    <>
      <div className="ch">
        <div>
          <h2>Assistant</h2>
          <p>Each question is answered on its own.</p>
        </div>
        {chat.messages.length > 0 && (
          <button type="button" className="iconb" aria-label="Clear the conversation" onClick={chat.clear}>
            <Icon name="trash" />
          </button>
        )}
        {!full && (
          <button type="button" className="iconb" aria-label="Close assistant" onClick={onClose}>
            <Icon name="x" />
          </button>
        )}
      </div>
      <div
        className="thread"
        ref={thread}
        tabIndex={0}
        role="region"
        aria-label="Conversation"
        onScroll={(e) => {
          const t = e.currentTarget;
          pinned.current = t.scrollHeight - t.scrollTop - t.clientHeight < 60;
        }}
      >
        {chat.messages.length ? (
          <ol>
            {chat.messages.map((m, i) => (
              <Entry
                key={m.id}
                m={m}
                onRetry={() => {
                  const q = chat.messages[i - 1];
                  if (q)
                    ask(
                      q.text,
                      ws.columns.find((c) => c.name === q.about),
                    );
                }}
              />
            ))}
          </ol>
        ) : (
          <div className="intro">
            <h3>Ask about {ws.fileName}</h3>
            <p>Replies are written by an AI model and can be wrong. The assistant cannot change your table.</p>
          </div>
        )}
      </div>
      <div className="comp">
        {!chat.messages.length && (
          <div className="sug">
            {starters(ws, step).map((q) => (
              <button type="button" key={q} onClick={() => ask(q)}>
                {q}
              </button>
            ))}
          </div>
        )}
        {about && (
          <p className="attached">
            <span>
              About <b className="mono">{about.name}</b>
            </span>
            <button
              type="button"
              className="iconb"
              aria-label={`Remove ${about.name} from the question`}
              onClick={() => chat.attach(null)}
            >
              <Icon name="x" />
            </button>
          </p>
        )}
        <form onSubmit={submit}>
          <label className="vh" htmlFor="ask-field">
            Your question
          </label>
          <textarea
            id="ask-field"
            rows={2}
            placeholder="Ask a question"
            value={chat.draft}
            onChange={(e) => chat.setDraft(e.target.value)}
            onKeyDown={onKeyDown}
          />
          {waiting ? (
            <button type="button" className="sendb" aria-label="Stop the reply" onClick={chat.stop}>
              <Icon name="stop" />
            </button>
          ) : (
            <button type="submit" className="sendb" aria-label="Send" aria-disabled={off || undefined}>
              <Icon name="send" />
            </button>
          )}
        </form>
      </div>
    </>
  );
}

/** On small screens the assistant is a page of its own. */
export function ChatPage() {
  const ws = useWorkspace();
  const go = useNavigate();
  const step: StepId = ws.visited[ws.visited.length - 1] ?? 'upload';
  if (!ws.sessionId) return <NeedData title="Assistant" />;
  return (
    <div className="chatfull">
      <div className="vh">
        <Head title="Assistant" />
      </div>
      <Chat step={STEPS.some((x) => x.id === step) ? step : 'upload'} full onClose={() => go(`/${step}`)} />
    </div>
  );
}
