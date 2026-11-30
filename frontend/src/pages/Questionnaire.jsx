import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { groupsApi, quizApi } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';

function formatDate(value) {
  if (!value) return null;

  return new Date(value).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export default function Questionnaire() {
  const { groupId, questionnaireId } = useParams();
  const { token } = useAuth();
  const [group, setGroup] = useState(null);
  const [quiz, setQuiz] = useState(null);
  const [ranking, setRanking] = useState([]);
  const [result, setResult] = useState(null);
  const [answers, setAnswers] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setSubmitError('');

    Promise.all([
      groupsApi.get(groupId, token),
      quizApi.get(questionnaireId, token),
      quizApi.ranking(questionnaireId, token),
    ])
      .then(async ([groupData, quizData, rankingData]) => {
        if (!active) return;
        if (String(quizData.group_id) !== String(groupId)) {
          throw new Error('Este questionário não pertence a este grupo.');
        }

        setGroup(groupData);
        setQuiz(quizData);
        setRanking(rankingData);

        if (quizData.has_answered) {
          const resultData = await quizApi.result(questionnaireId, token);
          if (active) setResult(resultData);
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
  }, [groupId, questionnaireId, token]);

  function chooseOption(questionId, optionIndex) {
    setAnswers((current) => ({ ...current, [questionId]: optionIndex }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitError('');
    setNotice('');

    const missing = quiz.questions.filter((question) => answers[question.id] === undefined);
    if (missing.length > 0) {
      setSubmitError('Selecione uma alternativa para cada questão antes de enviar.');
      return;
    }

    setSubmitting(true);

    const payload = quiz.questions.map((question) => ({
      question_id: question.id,
      option_index: Number(answers[question.id]),
    }));

    try {
      const resultData = await quizApi.submit(questionnaireId, payload, token);
      const updatedQuiz = await quizApi.get(questionnaireId, token);
      const rankingData = await quizApi.ranking(questionnaireId, token);

      setResult(resultData);
      setQuiz(updatedQuiz);
      setRanking(rankingData);
      setNotice('Respostas enviadas! Confira seus acertos e o ranking abaixo.');
    } catch (err) {
      setSubmitError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="container page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">Questionário de estudo</span>
          <h1>{quiz?.title || 'Questionário'}</h1>
          <p>
            Responda às questões para avaliar o que aprendeu e compare seu
            resultado com os integrantes do grupo.
          </p>
        </div>
        <div className="page-heading-actions">
          <Link
            className="button button-outline"
            to={`/groups/${groupId}/questionnaires`}
          >
            ← Voltar aos questionários
          </Link>
        </div>
      </div>

      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {notice && <div className="alert alert-success" role="status">{notice}</div>}

      {loading ? (
        <div className="state-card">
          <div className="spinner" aria-hidden="true" />
          <p>Carregando questionário...</p>
        </div>
      ) : error ? null : !group?.is_member ? (
        <div className="state-card">
          <span className="state-icon" aria-hidden="true">🔒</span>
          <h2>Questionário indisponível</h2>
          <p>Entre no grupo para responder e acompanhar o ranking.</p>
        </div>
      ) : (
        <div className="quiz-layout">
          <section className="panel quiz-main">
            {result ? (
              <>
                <div className="quiz-result-summary">
                  <div>
                    <h2>Seu resultado</h2>
                    <p className="muted">
                      Enviado em{' '}
                      {new Date(result.submitted_at).toLocaleString('pt-BR')}
                    </p>
                  </div>
                  <div className="quiz-score">
                    <strong>
                      {result.score}/{result.total_questions}
                    </strong>
                    <span>acertos</span>
                  </div>
                </div>

                <div className="quiz-question-list">
                  {result.questions.map((question) => (
                    <article className="quiz-feedback" key={question.question_id}>
                      <div className="quiz-feedback-header">
                        <h3>{question.position}. {question.prompt}</h3>
                        <span
                          className={`status-badge ${
                            question.is_correct
                              ? 'status-badge-success'
                              : 'status-badge-error'
                          }`}
                        >
                          {question.is_correct ? 'Correto' : 'Incorreto'}
                        </span>
                      </div>
                      <p className="muted">
                        Sua resposta: {question.options[question.selected_option]}
                      </p>
                      {!question.is_correct && (
                        <p className="quiz-correct-answer">
                          Resposta correta: {question.options[question.correct_option]}
                        </p>
                      )}
                    </article>
                  ))}
                </div>
              </>
            ) : (
              <form onSubmit={handleSubmit}>
                <div className="quiz-main-header">
                  <div>
                    <h2>Questões</h2>
                    <p className="muted">
                      {quiz.questions.length}{' '}
                      {quiz.questions.length === 1 ? 'questão' : 'questões'} · uma
                      alternativa correta por questão
                      {formatDate(quiz.created_at)
                        ? ` · criado em ${formatDate(quiz.created_at)}`
                        : ''}
                    </p>
                  </div>
                </div>

                {submitError && (
                  <div className="alert alert-error" role="alert">{submitError}</div>
                )}

                <div className="quiz-question-list">
                  {quiz.questions.map((question) => (
                    <fieldset className="quiz-question" key={question.id}>
                      <legend>
                        {question.position}. {question.prompt}
                      </legend>
                      <div className="quiz-options">
                        {question.options.map((option, optionIndex) => (
                          <label
                            className={`quiz-option ${
                              answers[question.id] === optionIndex ? 'selected' : ''
                            }`}
                            key={optionIndex}
                          >
                            <input
                              type="radio"
                              name={`question-${question.id}`}
                              value={optionIndex}
                              checked={answers[question.id] === optionIndex}
                              onChange={() => chooseOption(question.id, optionIndex)}
                            />
                            <span>{option}</span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  ))}
                </div>

                <div className="form-actions">
                  <button
                    className="button button-primary"
                    type="submit"
                    disabled={submitting}
                  >
                    {submitting ? 'Enviando...' : 'Enviar respostas'}
                  </button>
                </div>
              </form>
            )}
          </section>

          <aside className="panel quiz-side">
            <h2>Ranking</h2>
            <p className="muted">
              Integrantes com a mesma quantidade de acertos dividem a colocação.
            </p>

            {ranking.length === 0 ? (
              <div className="quiz-ranking-empty">
                <span className="state-icon" aria-hidden="true">🏆</span>
                <p>Nenhum integrante respondeu ainda.</p>
              </div>
            ) : (
              <ol className="quiz-ranking">
                {ranking.map((entry) => (
                  <li
                    className={`ranking-row ${entry.is_own ? 'ranking-row-own' : ''}`}
                    key={entry.user_id}
                  >
                    <span className="ranking-position">
                      {entry.position}º
                    </span>
                    <span className="ranking-identity">
                      <strong>
                        {entry.name}
                        {entry.is_own ? ' (você)' : ''}
                      </strong>
                      <small>
                        {new Date(entry.submitted_at).toLocaleDateString('pt-BR')}
                      </small>
                    </span>
                    <span className="ranking-score">
                      {entry.score}/{entry.total_questions}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
