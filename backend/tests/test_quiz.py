"""Unit tests for questionnaire correction and ranking rules."""
from datetime import datetime, timezone
import unittest

from fastapi import HTTPException
from pydantic import ValidationError

from backend.models import QuizAnswer, QuizCreate
from backend.routers.quiz import build_ranking, score_answers, validate_answers

SUBMITTED_AT = datetime(2026, 1, 1, tzinfo=timezone.utc)


def ranking_row(user_id, score):
    return {
        "user_id": user_id,
        "score": score,
        "submitted_at": SUBMITTED_AT,
        "name": f"Estudante {user_id}",
    }


def question(question_id, correct_option=1, option_count=4):
    return {
        "id": question_id,
        "position": question_id,
        "prompt": f"Questão {question_id}",
        "options": [f"Alternativa {index}" for index in range(option_count)],
        "correct_option": correct_option,
    }


class RankingTests(unittest.TestCase):
    def test_tied_scores_share_the_same_position(self):
        rows = [
            ranking_row(1, 10),
            ranking_row(2, 10),
            ranking_row(3, 7),
            ranking_row(4, 7),
            ranking_row(5, 2),
        ]

        ranking = build_ranking(rows, total_questions=5, current_user_id=3)

        self.assertEqual([entry.position for entry in ranking], [1, 1, 3, 3, 5])
        self.assertEqual([entry.score for entry in ranking], [10, 10, 7, 7, 2])
        self.assertEqual([entry.is_own for entry in ranking], [False, False, True, False, False])
        self.assertTrue(all(entry.total_questions == 5 for entry in ranking))

    def test_empty_ranking(self):
        self.assertEqual(build_ranking([], total_questions=3, current_user_id=1), [])


class AnswerValidationTests(unittest.TestCase):
    def test_validate_answers_accepts_one_answer_per_question(self):
        questions = [question(1), question(2)]
        answers = [QuizAnswer(question_id=1, option_index=1), QuizAnswer(question_id=2, option_index=3)]

        questions_by_id = validate_answers(answers, questions)

        self.assertEqual(set(questions_by_id), {1, 2})

    def test_validate_answers_rejects_incomplete_submission(self):
        with self.assertRaises(HTTPException) as raised:
            validate_answers([QuizAnswer(question_id=1, option_index=0)], [question(1), question(2)])

        self.assertEqual(raised.exception.status_code, 400)

    def test_validate_answers_rejects_duplicate_question(self):
        answers = [QuizAnswer(question_id=1, option_index=0)] * 2

        with self.assertRaises(HTTPException) as raised:
            validate_answers(answers, [question(1)])

        self.assertEqual(raised.exception.status_code, 400)

    def test_validate_answers_rejects_unknown_question_and_option(self):
        with self.assertRaises(HTTPException):
            validate_answers([QuizAnswer(question_id=99, option_index=0)], [question(1)])

        with self.assertRaises(HTTPException):
            validate_answers([QuizAnswer(question_id=1, option_index=9)], [question(1)])

    def test_score_answers_uses_the_server_side_correct_options(self):
        questions = [question(1, correct_option=2), question(2, correct_option=0)]
        questions_by_id = {item["id"]: item for item in questions}
        answers = [QuizAnswer(question_id=1, option_index=2), QuizAnswer(question_id=2, option_index=3)]

        self.assertEqual(score_answers(answers, questions_by_id), 1)


class QuizCreationTests(unittest.TestCase):
    def test_question_requires_an_existing_correct_option(self):
        with self.assertRaises(ValidationError):
            QuizCreate(
                title="Revisão",
                questions=[
                    {
                        "prompt": "Quanto é 2 + 2?",
                        "options": ["3", "4", "5"],
                        "correct_option": 3,
                    }
                ],
            )

    def test_question_rejects_duplicate_options(self):
        with self.assertRaises(ValidationError):
            QuizCreate(
                title="Revisão",
                questions=[
                    {
                        "prompt": "Quanto é 2 + 2?",
                        "options": ["4", "4"],
                        "correct_option": 0,
                    }
                ],
            )

    def test_quiz_accepts_a_valid_question(self):
        quiz = QuizCreate(
            title="Revisão",
            questions=[
                {
                    "prompt": "Quanto é 2 + 2?",
                    "options": ["3", " 4 ", "5"],
                    "correct_option": 1,
                }
            ],
        )

        self.assertEqual(quiz.questions[0].options[1], "4")
        self.assertEqual(quiz.questions[0].correct_option, 1)


if __name__ == "__main__":
    unittest.main()
