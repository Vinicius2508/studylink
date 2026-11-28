import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { groupsApi } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';

const CHAT_PAGE_SIZE = 50;

function getInitials(name) {
  const source = (name || 'SL').trim();
  const parts = source.split(/\s+/).filter(Boolean);

  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }

  return source.slice(0, 2).toUpperCase();
}

function messageTime(value) {
  if (!value) return null;

  return new Date(value).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function messageDay(value) {
  if (!value) return '';

  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);

  if (date.toDateString() === today.toDateString()) return 'Hoje';
  if (date.toDateString() === yesterday.toDateString()) return 'Ontem';

  return date.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

export default function GroupChat() {
  const { groupId } = useParams();
  const { token } = useAuth();
  const [group, setGroup] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [messages, setMessages] = useState([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [draft, setDraft] = useState('');
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [chatReloadKey, setChatReloadKey] = useState(0);
  const chatOffsetRef = useRef(0);
  const threadRef = useRef(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');

    groupsApi
      .get(groupId, token)
      .then((data) => {
        if (active) setGroup(data);
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [groupId, token]);

  useEffect(() => {
    if (!group?.is_member) return undefined;

    let active = true;
    setChatLoading(true);
    setChatError('');
    chatOffsetRef.current = 0;

    async function refresh() {
      try {
        const data = await groupsApi.messages(groupId, token, {
          limit: CHAT_PAGE_SIZE,
          offset: 0,
        });
        if (!active) return;
        chatOffsetRef.current = data.length;
        setHasOlderMessages(data.length === CHAT_PAGE_SIZE);
        setChatError('');
        setMessages((current) => {
          const freshIds = new Set(data.map((message) => message.id));
          return [
            ...data.slice().reverse(),
            ...current.filter((message) => !freshIds.has(message.id)),
          ];
        });
      } catch (err) {
        if (active) setChatError(err.message);
      } finally {
        if (active) setChatLoading(false);
      }
    }

    refresh();
    const timer = setInterval(refresh, 15000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [groupId, token, group?.is_member, chatReloadKey]);

  useEffect(() => {
    const thread = threadRef.current;
    if (thread) thread.scrollTop = thread.scrollHeight;
  }, [messages]);

  async function handleLoadOlderMessages() {
    setLoadingOlder(true);
    setChatError('');

    try {
      const data = await groupsApi.messages(groupId, token, {
        limit: CHAT_PAGE_SIZE,
        offset: chatOffsetRef.current,
      });
      chatOffsetRef.current += data.length;
      setHasOlderMessages(data.length === CHAT_PAGE_SIZE);
      setMessages((current) => {
        const knownIds = new Set(current.map((message) => message.id));
        return [
          ...data.slice().reverse().filter((message) => !knownIds.has(message.id)),
          ...current,
        ];
      });
    } catch (err) {
      setChatError(err.message);
    } finally {
      setLoadingOlder(false);
    }
  }

  async function handleSendMessage(event) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || chatBusy) return;

    setChatBusy(true);
    setChatError('');

    try {
      const sent = await groupsApi.sendMessage(groupId, content, token);
      setDraft('');
      setMessages((current) => [...current.filter((message) => message.id !== sent.id), sent]);
    } catch (err) {
      setChatError(err.message);
    } finally {
      setChatBusy(false);
    }
  }

  function handleKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      handleSendMessage(event);
    }
  }

  let lastDay = null;

  return (
    <div className="container page chat-page">
      {loading ? (
        <div className="state-card">
          <div className="spinner" aria-hidden="true" />
          <p>Carregando chat...</p>
        </div>
      ) : error ? (
        <>
          <div className="alert alert-error" role="alert">{error}</div>
          <Link className="button button-outline" to={`/groups/${groupId}`}>
            ← Voltar para o grupo
          </Link>
        </>
      ) : !group ? (
        <div className="state-card">
          <span className="state-icon" aria-hidden="true">🔍</span>
          <h2>Grupo não encontrado</h2>
          <p>Este grupo pode ter sido removido ou o link está incorreto.</p>
          <Link className="button button-primary" to="/groups">Ver grupos</Link>
        </div>
      ) : !group.is_member ? (
        <div className="state-card">
          <span className="state-icon" aria-hidden="true">🔒</span>
          <h2>Chat restrito aos integrantes</h2>
          <p>Entre no grupo para conversar com os demais participantes.</p>
          <Link className="button button-primary" to={`/groups/${groupId}`}>
            Ver o grupo
          </Link>
        </div>
      ) : (
        <section className="chat-window" aria-label={`Chat do grupo ${group.name}`}>
          <header className="chat-window-header">
            <Link
              className="chat-back"
              to={`/groups/${groupId}`}
              aria-label="Voltar para o grupo"
              title="Voltar para o grupo"
            >
              ←
            </Link>
            <span className="chat-contact-avatar" aria-hidden="true">
              {getInitials(group.name)}
            </span>
            <div className="chat-contact">
              <strong>{group.name}</strong>
              <span>
                {group.subject}
                {group.member_count
                  ? ` · ${group.member_count} ${group.member_count === 1 ? 'integrante' : 'integrantes'}`
                  : ''}
              </span>
            </div>
            <button
              type="button"
              className="chat-refresh"
              disabled={chatLoading}
              onClick={() => setChatReloadKey((key) => key + 1)}
              aria-label="Atualizar mensagens"
              title="Atualizar mensagens"
            >
              ↻
            </button>
          </header>

          {chatError && (
            <div className="chat-error" role="alert">{chatError}</div>
          )}

          <div className="chat-thread" ref={threadRef} aria-live="polite">
            {hasOlderMessages && (
              <button
                type="button"
                className="chat-load-older"
                disabled={loadingOlder}
                onClick={handleLoadOlderMessages}
              >
                {loadingOlder ? 'Carregando...' : 'Carregar mensagens antigas'}
              </button>
            )}

            {chatLoading && messages.length === 0 ? (
              <p className="chat-thread-empty">Carregando mensagens...</p>
            ) : messages.length === 0 ? (
              <div className="chat-thread-empty">
                <span className="chat-empty-icon" aria-hidden="true">💬</span>
                <h2>Nenhuma mensagem ainda</h2>
                <p>Envie a primeira mensagem para começar a conversa.</p>
              </div>
            ) : (
              messages.map((message) => {
                const day = messageDay(message.created_at);
                const showDay = day !== lastDay;
                lastDay = day;

                return (
                  <Fragment key={message.id}>
                    {showDay && (
                      <div className="chat-day-divider"><span>{day}</span></div>
                    )}
                    <article
                      className={`chat-bubble-row${message.is_own ? ' chat-bubble-own' : ''}`}
                    >
                      {!message.is_own && (
                        <span className="chat-bubble-avatar" aria-hidden="true">
                          {getInitials(message.author_name || 'Estudante')}
                        </span>
                      )}
                      <div className="chat-bubble">
                        {!message.is_own && (
                          <span className="chat-bubble-author">
                            {message.author_name || 'Estudante'}
                          </span>
                        )}
                        <p>{message.content}</p>
                        <span className="chat-bubble-time">
                          {messageTime(message.created_at)}
                        </span>
                      </div>
                    </article>
                  </Fragment>
                );
              })
            )}
          </div>

          <form className="chat-composer" onSubmit={handleSendMessage}>
            <span className="chat-composer-plus" aria-hidden="true">+</span>
            <label className="sr-only" htmlFor="chat-message">
              Mensagem para o grupo
            </label>
            <textarea
              id="chat-message"
              rows={1}
              maxLength={2000}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Mensagem"
            />
            <button
              type="submit"
              className="chat-send"
              disabled={chatBusy || !draft.trim()}
              aria-label="Enviar mensagem"
              title="Enviar mensagem"
            >
              ➤
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
