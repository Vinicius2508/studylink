"""Group questionnaires: create quizzes, answer them and rank the results."""
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, status

from backend.database import get_db
from backend.dependencies import get_current_user
from backend.models import (
    QuizAnswer,
    QuizCreate,
    QuizDetailOut,
    QuizOut,
    QuizQuestionOut,
    QuizRankingEntry,
    QuizResultOut,
    QuizSubmit,
)

router = APIRouter(tags=["questionnaires"])

_QUIZ_SELECT = """
SELECT
    q.id,
    q.group_id,
    q.title,
    q.created_by,
    q.created_at,
    COALESCE(NULLIF(ap.name, ''), split_part(u.email, '@', 1)) AS creator_name,
    (SELECT COUNT(*) FROM group_quiz_questions AS qq
     WHERE qq.questionnaire_id = q.id) AS question_count,
    EXISTS (
        SELECT 1 FROM group_quiz_responses AS r
        WHERE r.questionnaire_id = q.id AND r.user_id = %(current_user_id)s
    ) AS has_answered,
    (SELECT r.score FROM group_quiz_responses AS r
     WHERE r.questionnaire_id = q.id AND r.user_id = %(current_user_id)s) AS my_score
FROM group_questionnaires AS q
JOIN users AS u ON u.id = q.created_by
LEFT JOIN academic_profiles AS ap ON ap.user_id = q.created_by
"""


def _require_group(cur, group_id: int) -> Dict[str, Any]:
    """Return the group row or raise a 404 for an unknown group."""
    cur.execute("SELECT id FROM study_groups WHERE id = %s", (group_id,))
    group = cur.fetchone()
    if group is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Group not found",
        )
    return group


def _membership(cur, group_id: int, user_id: int) -> Optional[str]:
    """Return the student's role in a group, or None when not a member."""
    cur.execute(
        "SELECT role FROM group_members WHERE group_id = %s AND user_id = %s",
        (group_id, user_id),
    )
    row = cur.fetchone()
    return row["role"] if row is not None else None


def _require_member(cur, group_id: int, user_id: int) -> None:
    """Restrict questionnaires to students who participate in the group."""
    if _membership(cur, group_id, user_id) is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Apenas integrantes podem acessar os questionários deste grupo.",
        )


def _require_admin(cur, group_id: int, user_id: int) -> None:
    """Restrict questionnaire creation to the group's administrators."""
    if _membership(cur, group_id, user_id) != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Apenas administradores podem criar questionários.",
        )


def _require_questionnaire(cur, questionnaire_id: int) -> Dict[str, Any]:
    """Return a questionnaire's group id or raise a 404 when it does not exist."""
    cur.execute(
        """
        SELECT id, group_id, title, created_at
        FROM group_questionnaires
        WHERE id = %s
        """,
        (questionnaire_id,),
    )
    questionnaire = cur.fetchone()
    if questionnaire is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Questionário não encontrado.",
        )
    return questionnaire


def _fetch_quiz(cur, questionnaire_id: int, current_user_id: int) -> Dict[str, Any]:
    """Fetch a questionnaire with the current student's progress."""
    cur.execute(
        f"{_QUIZ_SELECT} WHERE q.id = %(questionnaire_id)s",
        {"questionnaire_id": questionnaire_id, "current_user_id": current_user_id},
    )
    quiz = cur.fetchone()
    if quiz is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Questionário não encontrado.",
        )
    return quiz


def _fetch_questions(cur, questionnaire_id: int) -> List[Dict[str, Any]]:
    """Fetch a questionnaire's questions in the author's order."""
    cur.execute(
        """
        SELECT id, position, prompt, options, correct_option
        FROM group_quiz_questions
        WHERE questionnaire_id = %s
        ORDER BY position ASC, id ASC
        """,
        (questionnaire_id,),
    )
    return cur.fetchall()


def _fetch_result(
    cur,
    questionnaire_id: int,
    current_user_id: int,
) -> Optional[Dict[str, Any]]:
    """Fetch the current student's corrected submission, if it exists."""
    cur.execute(
        """
        SELECT id, score, submitted_at
        FROM group_quiz_responses
        WHERE questionnaire_id = %s AND user_id = %s
        """,
        (questionnaire_id, current_user_id),
    )
    response = cur.fetchone()
    if response is None:
        return None

    cur.execute(
        """
        SELECT
            qq.id AS question_id,
            qq.position,
            qq.prompt,
            qq.options,
            qa.selected_option,
            qq.correct_option,
            qa.is_correct
        FROM group_quiz_answers AS qa
        JOIN group_quiz_questions AS qq ON qq.id = qa.question_id
        WHERE qa.response_id = %(response_id)s
        ORDER BY qq.position ASC, qq.id ASC
        """,
        {"response_id": response["id"]},
    )
    response["questions"] = cur.fetchall()
    return response


def validate_answers(
    answers: List[QuizAnswer],
    questions: List[Dict[str, Any]],
) -> Dict[int, Dict[str, Any]]:
    """Ensure every question is answered once and return questions by id."""
    questions_by_id = {question["id"]: question for question in questions}
    answered_ids = set()

    for answer in answers:
        if answer.question_id not in questions_by_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Este questionário não contém a questão informada.",
            )
        if answer.question_id in answered_ids:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cada questão deve ser respondida apenas uma vez.",
            )
        if answer.option_index >= len(questions_by_id[answer.question_id]["options"]):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="A alternativa escolhida não existe.",
            )
        answered_ids.add(answer.question_id)

    if len(answered_ids) != len(questions):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Responda todas as questões do questionário.",
        )

    return questions_by_id


def score_answers(
    answers: List[QuizAnswer],
    questions_by_id: Dict[int, Dict[str, Any]],
) -> int:
    """Count how many answers match the correct option, using server-side data."""
    return sum(
        1
        for answer in answers
        if answer.option_index == questions_by_id[answer.question_id]["correct_option"]
    )


def build_ranking(
    rows: List[Dict[str, Any]],
    total_questions: int,
    current_user_id: int,
) -> List[QuizRankingEntry]:
    """Assign competition positions to rows ordered by score (descending).

    Students with the same number of correct answers share a position; the
    following position skips as many places as there are tied students.
    """
    ranking: List[QuizRankingEntry] = []
    previous_score: Optional[int] = None
    position = 0

    for index, row in enumerate(rows, start=1):
        score = row["score"]
        if previous_score is None or score != previous_score:
            position = index
            previous_score = score
        ranking.append(
            QuizRankingEntry(
                position=position,
                user_id=row["user_id"],
                name=row["name"],
                score=score,
                total_questions=total_questions,
                submitted_at=row["submitted_at"],
                is_own=row["user_id"] == current_user_id,
            )
        )

    return ranking


@router.post(
    "/groups/{group_id}/questionnaires",
    response_model=QuizOut,
    status_code=status.HTTP_201_CREATED,
)
def create_questionnaire(
    group_id: int,
    quiz_in: QuizCreate,
    current_user: dict = Depends(get_current_user),
    db=Depends(get_db),
):
    """Create a questionnaire for the group's members to answer."""
    with db.cursor() as cur:
        _require_group(cur, group_id)
        _require_admin(cur, group_id, current_user["id"])

        cur.execute(
            """
            INSERT INTO group_questionnaires (group_id, title, created_by)
            VALUES (%s, %s, %s)
            RETURNING id
            """,
            (group_id, quiz_in.title, current_user["id"]),
        )
        questionnaire_id = cur.fetchone()["id"]

        for position, question in enumerate(quiz_in.questions, start=1):
            cur.execute(
                """
                INSERT INTO group_quiz_questions
                    (questionnaire_id, position, prompt, options, correct_option)
                VALUES (%s, %s, %s, %s, %s)
                """,
                (
                    questionnaire_id,
                    position,
                    question.prompt,
                    question.options,
                    question.correct_option,
                ),
            )
        quiz = _fetch_quiz(cur, questionnaire_id, current_user["id"])

    db.commit()
    return QuizOut(**quiz)


@router.get("/groups/{group_id}/questionnaires", response_model=List[QuizOut])
def list_questionnaires(
    group_id: int,
    current_user: dict = Depends(get_current_user),
    db=Depends(get_db),
):
    """List every questionnaire shared with the group's members, newest first."""
    with db.cursor() as cur:
        _require_group(cur, group_id)
        _require_member(cur, group_id, current_user["id"])
        cur.execute(
            f"{_QUIZ_SELECT} WHERE q.group_id = %(group_id)s "
            "ORDER BY q.created_at DESC, q.id DESC",
            {"group_id": group_id, "current_user_id": current_user["id"]},
        )
        quizzes = cur.fetchall()

    return [QuizOut(**quiz) for quiz in quizzes]


@router.get("/questionnaires/{questionnaire_id}", response_model=QuizDetailOut)
def read_questionnaire(
    questionnaire_id: int,
    current_user: dict = Depends(get_current_user),
    db=Depends(get_db),
):
    """Return the same questions to every group member, hiding the answers."""
    with db.cursor() as cur:
        questionnaire = _require_questionnaire(cur, questionnaire_id)
        _require_member(cur, questionnaire["group_id"], current_user["id"])
        quiz = _fetch_quiz(cur, questionnaire_id, current_user["id"])
        questions = _fetch_questions(cur, questionnaire_id)

    return QuizDetailOut(
        **quiz,
        questions=[QuizQuestionOut(**question) for question in questions],
    )


@router.post(
    "/questionnaires/{questionnaire_id}/answers",
    response_model=QuizResultOut,
    status_code=status.HTTP_201_CREATED,
)
def submit_answers(
    questionnaire_id: int,
    submission: QuizSubmit,
    current_user: dict = Depends(get_current_user),
    db=Depends(get_db),
):
    """Correct the student's answers and register the number of hits."""
    answers: List[QuizAnswer] = submission.answers

    with db.cursor() as cur:
        questionnaire = _require_questionnaire(cur, questionnaire_id)
        _require_member(cur, questionnaire["group_id"], current_user["id"])

        cur.execute(
            """
            SELECT 1 FROM group_quiz_responses
            WHERE questionnaire_id = %s AND user_id = %s
            """,
            (questionnaire_id, current_user["id"]),
        )
        if cur.fetchone() is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Você já respondeu este questionário.",
            )

        questions = _fetch_questions(cur, questionnaire_id)
        questions_by_id = validate_answers(answers, questions)
        score = score_answers(answers, questions_by_id)

        cur.execute(
            """
            INSERT INTO group_quiz_responses (questionnaire_id, user_id, score)
            VALUES (%s, %s, %s)
            RETURNING id
            """,
            (questionnaire_id, current_user["id"], score),
        )
        response_id = cur.fetchone()["id"]

        for answer in answers:
            is_correct = (
                answer.option_index
                == questions_by_id[answer.question_id]["correct_option"]
            )
            cur.execute(
                """
                INSERT INTO group_quiz_answers
                    (response_id, question_id, selected_option, is_correct)
                VALUES (%s, %s, %s, %s)
                """,
                (response_id, answer.question_id, answer.option_index, is_correct),
            )

        result = _fetch_result(cur, questionnaire_id, current_user["id"])

    db.commit()
    return QuizResultOut(
        questionnaire_id=questionnaire_id,
        score=result["score"],
        total_questions=len(questions),
        submitted_at=result["submitted_at"],
        questions=result["questions"],
    )


@router.get(
    "/questionnaires/{questionnaire_id}/result",
    response_model=QuizResultOut,
)
def read_result(
    questionnaire_id: int,
    current_user: dict = Depends(get_current_user),
    db=Depends(get_db),
):
    """Return the student's corrected submission after answering."""
    with db.cursor() as cur:
        questionnaire = _require_questionnaire(cur, questionnaire_id)
        _require_member(cur, questionnaire["group_id"], current_user["id"])
        result = _fetch_result(cur, questionnaire_id, current_user["id"])
        question_count = len(_fetch_questions(cur, questionnaire_id))

    if result is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Você ainda não respondeu este questionário.",
        )

    return QuizResultOut(
        questionnaire_id=questionnaire_id,
        score=result["score"],
        total_questions=question_count,
        submitted_at=result["submitted_at"],
        questions=result["questions"],
    )


@router.get(
    "/questionnaires/{questionnaire_id}/ranking",
    response_model=List[QuizRankingEntry],
)
def read_ranking(
    questionnaire_id: int,
    current_user: dict = Depends(get_current_user),
    db=Depends(get_db),
):
    """Rank the group's students by hits, sharing positions in case of ties."""
    with db.cursor() as cur:
        questionnaire = _require_questionnaire(cur, questionnaire_id)
        _require_member(cur, questionnaire["group_id"], current_user["id"])
        cur.execute(
            """
            SELECT
                r.user_id,
                r.score,
                r.submitted_at,
                COALESCE(NULLIF(ap.name, ''), split_part(u.email, '@', 1)) AS name
            FROM group_quiz_responses AS r
            JOIN users AS u ON u.id = r.user_id
            LEFT JOIN academic_profiles AS ap ON ap.user_id = r.user_id
            WHERE r.questionnaire_id = %(questionnaire_id)s
            ORDER BY r.score DESC, r.submitted_at ASC, r.user_id ASC
            """,
            {"questionnaire_id": questionnaire_id},
        )
        rows = cur.fetchall()
        total_questions = len(_fetch_questions(cur, questionnaire_id))

    return build_ranking(rows, total_questions, current_user["id"])
