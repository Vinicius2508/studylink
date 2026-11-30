import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { groupsApi, quizApi } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';

const EMPTY_QUESTION = () => ({
  prompt: '',
  options: ['', '', '', ''],
  correctOption: 0,
});

const EMPTY_FORM = () => ({
  title: '',
  questions: [EMPTY_QUESTION()],
});

function formatDate(value) {
  if (!value) return null;

  return new Date(value).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export default function GroupQuestionnaires() {
  const { groupId } = useParams();
  const { token } = useAuth();
  const [group, setGroup] = useState(null);
  const [quizzes, setQuizzes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM());
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');

    Promise.all([groupsApi.get(groupId, token), quizApi.list(groupId, token)])
      .then(([groupData, quizzesData]) => {
        if (active) {
          setGroup(groupData);
          setQuizzes(quizzesData);
        }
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

  function updateTitle(event) {
    setForm((current) => ({ ...current, title: event.target.value }));
  }

  function updateQuestion(index, changes) {
    setForm((current) => ({
      ...current,
      questions: current.questions.map((question, position) =>
        position === index ? { ...question, ...changes } : question,
      ),
    }));
  }

  function updateOption(questionIndex, optionIndex, value) {
    setForm((current) => ({
      ...current,
      questions: current.questions.map((question, position) =>
        position === questionIndex
          ? {
              ...question,
              options: question.options.map((option, optionPosition) =>
                optionPosition === optionIndex ? value : option,
              ),
            }
          : question,
      ),
    }));
  }

  function addQuestion() {
    setForm((current) => ({
      ...current,
      questions: [...current.questions, EMPTY_QUESTION()],
    }));
  }

  function removeQuestion(index) {
    setForm((current) => ({
      ...current,
      questions: current.questions.filter((_, position) => position !== index),
    }));
  }

  function addOption(questionIndex) {
    setForm((current) => ({
      ...current,
      questions: current.questions.map((question, position) =>
        position === questionIndex && question.options.length < 6
          ? { ...question, options: [...question.options, ''] }
          : question,
      ),
    }));
  }

  function removeOption(questionIndex, optionIndex) {
    setForm((current) => ({
      ...current,
      questions: current.questions.map((question, position) => {
        if (position !== questionIndex || question.options.length <= 2) return question;

        const options = question.options.filter((_, index) => index !== optionIndex);
        return {
          ...question,
          options,
          correctOption:
            question.correctOption === optionIndex
              ? 0
              : question.correctOption > optionIndex
                ? question.correctOption - 1
                : question.correctOption,
        };
      }),
    }));
  }

  function validateForm() {
    if (!form.title.trim()) return 'Informe o título do questionário.';

    for (const [index, question] of form.questions.entries()) {
      if (!question.prompt.trim()) {
        return `Informe o enunciado da questão ${index + 1}.`;
      }

      const options = question.options.map((option) => option.trim());
      if (options.some((option) => !option)) {
        return `Preencha todas as alternativas da questão ${index + 1}.`;
      }
      if (new Set(options.map((option) => option.toLocaleLowerCase('pt-BR'))).size !== options.length) {
        return `As alternativas da questão ${index + 1} não podem se repetir.`;
      }
    }

    return '';
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError('');

    const validationError = validateForm();
    if (validationError) {
      setFormError(validationError);
      return;
    }

    setSaving(true);
    setNotice('');

    const payload = {
      title: form.title.trim(),
      questions: form.questions.map((question) => ({
        prompt: question.prompt.trim(),
        options: question.options.map((option) => option.trim()),
        correct_option: Number(question.correctOption),
      })),
    };

    try {
      const created = await quizApi.create(groupId, payload, token);
      setQuizzes((current) => [created, ...current]);
      setForm(EMPTY_FORM());
      setShowForm(false);
      setNotice('Questionário criado e disponível para todos os integrantes!');
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="container page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">Grupo de estudo</span>
          <h1>Questionários</h1>
          <p>
            Elabore perguntas sobre o conteúdo estudado e compare os acertos
            com os demais integrantes.
          </p>
        </div>
        <div className="page-heading-actions">
          {group?.is_admin && !showForm && (
            <button
              type="button"
              className="button button-primary"
              onClick={() => {
                setForm(EMPTY_FORM());
                setFormError('');
                setShowForm(true);
              }}
            >
              Novo questionário
            </button>
          )}
          <Link className="button button-outline" to={`/groups/${groupId}`}>
            ← Voltar para o grupo
          </Link>
        </div>
      </div>

      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {notice && <div className="alert alert-success" role="status">{notice}</div>}

      {loading ? (
        <div className="state-card">
          <div className="spinner" aria-hidden="true" />
          <p>Carregando questionários...</p>
        </div>
      ) : error ? null : !group?.is_member ? (
        <div className="state-card">
          <span className="state-icon" aria-hidden="true">🔒</span>
          <h2>Questionários indisponíveis</h2>
          <p>Entre no grupo para responder e acompanhar o ranking.</p>
        </div>
      ) : (
        <>
          {showForm && (
            <form className="panel quiz-editor" onSubmit={handleSubmit}>
              <div className="quiz-editor-header">
                <div>
                  <h2>Novo questionário</h2>
                  <p className="muted">
                    Todas as questões terão a mesma visibilidade para os integrantes.
                  </p>
                </div>
                <button
                  type="button"
                  className="button button-outline button-small"
                  onClick={() => setShowForm(false)}
                >
                  Cancelar
                </button>
              </div>

              {formError && <div className="alert alert-error" role="alert">{formError}</div>}

              <div className="field">
                <label htmlFor="quiz-title">Título</label>
                <input
                  id="quiz-title"
                  type="text"
                  required
                  maxLength={120}
                  placeholder="Ex.: Revisão de funções"
                  value={form.title}
                  onChange={updateTitle}
                />
              </div>

              <div className="quiz-question-list">
                {form.questions.map((question, questionIndex) => (
                  <div className="quiz-question-editor" key={questionIndex}>
                    <div className="quiz-question-editor-header">
                      <h3>Questão {questionIndex + 1}</h3>
                      {form.questions.length > 1 && (
                        <button
                          type="button"
                          className="text-link"
                          onClick={() => removeQuestion(questionIndex)}
                        >
                          Remover questão
                        </button>
                      )}
                    </div>

                    <div className="field">
                      <label htmlFor={`quiz-prompt-${questionIndex}`}>Enunciado</label>
                      <textarea
                        id={`quiz-prompt-${questionIndex}`}
                        required
                        rows={2}
                        maxLength={500}
                        placeholder="Escreva a pergunta sobre o conteúdo estudado"
                        value={question.prompt}
                        onChange={(event) =>
                          updateQuestion(questionIndex, { prompt: event.target.value })
                        }
                      />
                    </div>

                    <fieldset className="quiz-options-editor">
                      <legend>Alternativas (marque a correta)</legend>
                      {question.options.map((option, optionIndex) => (
                        <div className="quiz-option-editor" key={optionIndex}>
                          <label className="quiz-correct-toggle">
                            <input
                              type="radio"
                              name={`correct-${questionIndex}`}
                              checked={question.correctOption === optionIndex}
                              onChange={() =>
                                updateQuestion(questionIndex, { correctOption: optionIndex })
                              }
                              aria-label={`Marcar alternativa ${optionIndex + 1} como correta`}
                            />
                            <span className="tag tag-accent">Correta</span>
                          </label>
                          <input
                            type="text"
                            required
                            maxLength={200}
                            placeholder={`Alternativa ${optionIndex + 1}`}
                            value={option}
                            onChange={(event) =>
                              updateOption(questionIndex, optionIndex, event.target.value)
                            }
                          />
                          {question.options.length > 2 && (
                            <button
                              type="button"
                              className="quiz-option-remove"
                              aria-label={`Remover alternativa ${optionIndex + 1}`}
                              onClick={() => removeOption(questionIndex, optionIndex)}
                            >
                              ×
                            </button>
                          )}
                        </div>
                      ))}
                    </fieldset>

                    {question.options.length < 6 && (
                      <button
                        type="button"
                        className="text-link"
                        onClick={() => addOption(questionIndex)}
                      >
                        + Adicionar alternativa
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="form-actions">
                <button
                  type="button"
                  className="button button-outline"
                  onClick={addQuestion}
                  disabled={form.questions.length >= 20}
                >
                  + Adicionar questão
                </button>
                <button className="button button-primary" type="submit" disabled={saving}>
                  {saving ? 'Criando...' : 'Criar questionário'}
                </button>
              </div>
            </form>
          )}

          <section className="quiz-list">
            <h2>Questionários do grupo</h2>
            {quizzes.length === 0 ? (
              <div className="state-card">
                <span className="state-icon" aria-hidden="true">📝</span>
                <h3>Nenhum questionário ainda</h3>
                <p>
                  {group.is_admin
                    ? 'Crie o primeiro questionário após a atividade de estudo.'
                    : 'Aguarde o administrador criar um questionário para o grupo.'}
                </p>
              </div>
            ) : (
              <div className="quiz-grid">
                {quizzes.map((quiz) => (
                  <article className="panel quiz-card" key={quiz.id}>
                    <div className="quiz-card-header">
                      <div>
                        <h3>{quiz.title}</h3>
                        <p className="muted">
                          Por {quiz.creator_name || 'um integrante'}
                          {formatDate(quiz.created_at) ? ` · ${formatDate(quiz.created_at)}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="quiz-card-tags">
                      <span className="tag">
                        {quiz.question_count}{' '}
                        {quiz.question_count === 1 ? 'questão' : 'questões'}
                      </span>
                      {quiz.has_answered ? (
                        <span className="status-badge status-badge-success">
                          {quiz.my_score}/{quiz.question_count} acertos
                        </span>
                      ) : (
                        <span className="status-badge status-badge-pending">
                          Aguardando resposta
                        </span>
                      )}
                    </div>
                    <div className="quiz-card-actions">
                      <Link
                        className="button button-primary button-small"
                        to={`/groups/${groupId}/questionnaires/${quiz.id}`}
                      >
                        {quiz.has_answered ? 'Ver resultado e ranking' : 'Responder'}
                      </Link>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
