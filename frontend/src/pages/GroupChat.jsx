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

function formatFileSize(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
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
  const [attachOpen, setAttachOpen] = useState(false);
  const [attachMode, setAttachMode] = useState('link');
  const [linkTitle, setLinkTitle] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const chatOffsetRef = useRef(0);
  const threadRef = useRef(null);
  const fileInputRef = useRef(null);
  const scrollAnchorRef = useRef(null);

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
          // The API already returns chronological order: oldest first, newest last.
          const freshIds = new Set(data.map((message) => message.id));
          return [
            ...data,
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
    if (!thread) return;

    const anchor = scrollAnchorRef.current;
    if (anchor) {
      thread.scrollTop = anchor.scrollTop + (thread.scrollHeight - anchor.scrollHeight);
      scrollAnchorRef.current = null;
      return;
    }

    thread.scrollTop = thread.scrollHeight;
  }, [messages]);

  function appendSentMessage(sent) {
    setMessages((current) => [...current.filter((message) => message.id !== sent.id), sent]);
  }

  function resetAttachments() {
    setAttachOpen(false);
    setLinkTitle('');
    setLinkUrl('');
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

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
      const thread = threadRef.current;
      if (thread) {
        scrollAnchorRef.current = {
          scrollTop: thread.scrollTop,
          scrollHeight: thread.scrollHeight,
        };
      }
      setMessages((current) => {
        // Older pages stay above the current ones, also in chronological order.
        const knownIds = new Set(current.map((message) => message.id));
        return [
          ...data.filter((message) => !knownIds.has(message.id)),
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
      const sent = await groupsApi.sendMessage(groupId, { content }, token);
      setDraft('');
      appendSentMessage(sent);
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

  async function handleLinkSubmit(event) {
    event.preventDefault();
    const title = linkTitle.trim();
    const url = linkUrl.trim();
    if ((!title || !url) || chatBusy) return;
    if (!/^https?:\/\//i.test(url)) {
      setChatError('O link deve começar com http:// ou https://');
      return;
    }

    setChatBusy(true);
    setChatError('');

    try {
      const sent = await groupsApi.sendMessage(
        groupId,
        { content: draft.trim(), attachment: { title, url } },
        token,
      );
      setDraft('');
      appendSentMessage(sent);
      resetAttachments();
    } catch (err) {
      setChatError(err.message);
    } finally {
      setChatBusy(false);
    }
  }

  async function handleFileSubmit(event) {
    event.preventDefault();
    if (!selectedFile || chatBusy) return;

    setChatBusy(true);
    setChatError('');

    try {
      const sent = await groupsApi.sendFileMessage(
        groupId,
        { file: selectedFile, content: draft.trim() },
        token,
      );
      setDraft('');
      appendSentMessage(sent);
      resetAttachments();
    } catch (err) {
      setChatError(err.message);
    } finally {
      setChatBusy(false);
    }
  }

  async function handleDownload(attachment) {
    setChatError('');

    try {
      const blob = await groupsApi.downloadAttachment(groupId, attachment.id, token);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = attachment.file_name || attachment.title || 'anexo';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setChatError(err.message);
    }
  }

  function renderAttachment(attachment, message) {
    const sharedBy = message.is_own ? 'Você' : (message.author_name || 'Estudante');
    const meta = attachment.kind === 'link'
      ? `Link · compartilhado por ${sharedBy}`
      : `${formatFileSize(attachment.file_size)} · compartilhado por ${sharedBy}`;

    return (
      <div className="chat-attachment" key={attachment.id}>
        <span className="chat-attachment-icon" aria-hidden="true">
          {attachment.kind === 'link' ? '🔗' : '📎'}
        </span>
        <div className="chat-attachment-body">
          {attachment.kind === 'link' ? (
            <a href={attachment.url} target="_blank" rel="noopener noreferrer">
              {attachment.title}
            </a>
          ) : (
            <button type="button" onClick={() => handleDownload(attachment)}>
              {attachment.title}
            </button>
          )}
          <span className="chat-attachment-meta">{meta}</span>
        </div>
        <span className="chat-attachment-arrow" aria-hidden="true">
          {attachment.kind === 'link' ? '↗' : '⬇'}
        </span>
      </div>
    );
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
          <p>Entre no grupo para conversar e compartilhar materiais.</p>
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
                <p>Envie uma mensagem ou anexe um material para começar a conversa.</p>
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
                        {message.content && <p>{message.content}</p>}
                        {message.attachments?.length > 0 && (
                          <div className="chat-attachments">
                            {message.attachments.map((attachment) =>
                              renderAttachment(attachment, message),
                            )}
                          </div>
                        )}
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

          {attachOpen && (
            <div className="chat-attach-panel">
              <div className="chat-attach-tabs">
                <button
                  type="button"
                  className={attachMode === 'link' ? 'active' : ''}
                  onClick={() => setAttachMode('link')}
                >
                  🔗 Link
                </button>
                <button
                  type="button"
                  className={attachMode === 'file' ? 'active' : ''}
                  onClick={() => setAttachMode('file')}
                >
                  📎 Arquivo
                </button>
                <button
                  type="button"
                  className="chat-attach-close"
                  onClick={resetAttachments}
                  aria-label="Fechar anexo"
                  title="Fechar anexo"
                >
                  ×
                </button>
              </div>

              {attachMode === 'link' ? (
                <form className="chat-attach-form" onSubmit={handleLinkSubmit}>
                  <label className="sr-only" htmlFor="chat-attach-title">
                    Título do link
                  </label>
                  <input
                    id="chat-attach-title"
                    maxLength={120}
                    value={linkTitle}
                    onChange={(event) => setLinkTitle(event.target.value)}
                    placeholder="Título (ex.: Resumo de funções)"
                  />
                  <label className="sr-only" htmlFor="chat-attach-url">
                    Endereço do link
                  </label>
                  <input
                    id="chat-attach-url"
                    type="url"
                    maxLength={2048}
                    value={linkUrl}
                    onChange={(event) => setLinkUrl(event.target.value)}
                    placeholder="https://..."
                  />
                  <button
                    type="submit"
                    className="button button-primary button-small"
                    disabled={chatBusy || !linkTitle.trim() || !linkUrl.trim()}
                  >
                    {chatBusy ? 'Enviando...' : 'Compartilhar link'}
                  </button>
                </form>
              ) : (
                <form className="chat-attach-form" onSubmit={handleFileSubmit}>
                  <input
                    ref={fileInputRef}
                    className="sr-only"
                    id="chat-attach-file"
                    type="file"
                    onChange={(event) => setSelectedFile(event.target.files?.[0] || null)}
                  />
                  <label className="chat-attach-file" htmlFor="chat-attach-file">
                    {selectedFile ? selectedFile.name : 'Escolher arquivo'}
                  </label>
                  <span className="chat-attach-hint">Até 10 MB</span>
                  <button
                    type="submit"
                    className="button button-primary button-small"
                    disabled={chatBusy || !selectedFile}
                  >
                    {chatBusy ? 'Enviando...' : 'Enviar arquivo'}
                  </button>
                </form>
              )}
              <p className="chat-attach-hint chat-attach-caption-hint">
                Você pode escrever uma legenda no campo de mensagem abaixo.
              </p>
            </div>
          )}

          <form className="chat-composer" onSubmit={handleSendMessage}>
            <button
              type="button"
              className={`chat-composer-plus${attachOpen ? ' active' : ''}`}
              onClick={() => setAttachOpen((open) => !open)}
              aria-label="Anexar link ou arquivo"
              title="Anexar link ou arquivo"
            >
              +
            </button>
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
