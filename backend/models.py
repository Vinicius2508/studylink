"""Pydantic request/response schemas."""
from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator

_MAX_LIST_ITEMS = 50
_MAX_ITEM_LENGTH = 100


def clean_terms(values: Optional[List[str]]) -> Optional[List[str]]:
    """Trim, de-duplicate (case-insensitively) and drop empty list items."""
    if values is None:
        return None

    cleaned: List[str] = []
    seen = set()
    for item in values:
        item = item.strip()
        if not item:
            continue
        if len(item) > _MAX_ITEM_LENGTH:
            raise ValueError(
                f"Cada matéria/interesse deve ter no máximo {_MAX_ITEM_LENGTH} caracteres"
            )
        key = item.casefold()
        if key in seen:
            continue
        seen.add(key)
        cleaned.append(item)
    return cleaned


class UserRegister(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)


class UserLogin(BaseModel):
    email: EmailStr
    password: str


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"


class UserOut(BaseModel):
    email: str
    created_at: datetime


class AcademicProfileUpdate(BaseModel):
    name: Optional[str] = Field(default=None, max_length=120)
    bio: Optional[str] = Field(default=None, max_length=1000)
    academic_level: Optional[str] = Field(
        default=None,
        max_length=100,
        description="Nível acadêmico (ex.: Ensino Médio, Graduação, Pós-graduação)",
    )
    subjects: Optional[List[str]] = Field(default=None, max_length=_MAX_LIST_ITEMS)
    interests: Optional[List[str]] = Field(default=None, max_length=_MAX_LIST_ITEMS)

    @field_validator("name", "bio", "academic_level")
    @classmethod
    def strip_optional_text(cls, value: Optional[str]) -> Optional[str]:
        """Trim text fields and treat blank values as cleared fields."""
        if value is None:
            return None
        value = value.strip()
        return value or None

    @field_validator("subjects", "interests")
    @classmethod
    def clean_items(cls, value: Optional[List[str]]) -> Optional[List[str]]:
        """Trim, de-duplicate and drop empty subjects/interests."""
        return clean_terms(value)


class AcademicProfileOut(BaseModel):
    email: str
    name: Optional[str] = None
    bio: Optional[str] = None
    academic_level: Optional[str] = None
    subjects: List[str] = Field(default_factory=list)
    interests: List[str] = Field(default_factory=list)
    updated_at: datetime


class GroupCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(min_length=1, max_length=1000)
    subject: str = Field(
        min_length=1,
        max_length=100,
        description="Matéria ou assunto do grupo (ex.: Matemática, Programação)",
    )
    join_policy: str = Field(
        default="open",
        description="Forma de entrada: 'open' (entrada direta) ou 'approval' (pede aprovação)",
    )

    @field_validator("name", "description", "subject")
    @classmethod
    def strip_required_text(cls, value: str) -> str:
        """Trim text fields and reject values that are blank after trimming."""
        value = value.strip()
        if not value:
            raise ValueError("Informe nome, descrição e matéria do grupo")
        return value

    @field_validator("join_policy")
    @classmethod
    def normalize_join_policy(cls, value: str) -> str:
        """Normalize the join policy to one of the supported values."""
        policy = value.strip().lower()
        if policy not in {"open", "approval"}:
            raise ValueError("A forma de entrada deve ser 'open' ou 'approval'")
        return policy


class GroupOut(BaseModel):
    """Study group data that can be seen by other students."""

    id: int
    name: str
    description: str
    subject: str
    creator_id: int
    creator_name: Optional[str] = None
    member_count: int = 0
    is_member: bool = False
    is_admin: bool = False
    join_policy: str = "open"
    has_pending_request: bool = False
    created_at: datetime


class GroupMemberOut(BaseModel):
    """A student registered as a member of a study group."""

    id: int
    name: Optional[str] = None
    role: str
    joined_at: datetime


class JoinRequestOut(BaseModel):
    """A student's request to join a group that requires approval."""

    id: int
    group_id: int
    user_id: int
    name: Optional[str] = None
    status: str
    created_at: datetime
    decided_at: Optional[datetime] = None
    decided_by: Optional[int] = None


class GroupAttachmentLink(BaseModel):
    """A link attached to a chat message."""

    title: str = Field(min_length=1, max_length=120)
    url: str = Field(min_length=1, max_length=2048)

    @field_validator("title")
    @classmethod
    def strip_title(cls, value: str) -> str:
        """Trim the title and reject values that are blank after trimming."""
        value = value.strip()
        if not value:
            raise ValueError("Informe um título para o anexo.")
        return value

    @field_validator("url")
    @classmethod
    def normalize_url(cls, value: str) -> str:
        """Require an http(s) link for shared materials."""
        value = value.strip()
        if not value.lower().startswith(("http://", "https://")):
            raise ValueError("O link deve começar com http:// ou https://")
        return value


class GroupAttachmentOut(BaseModel):
    """A link or file attached to a group chat message."""

    id: int
    message_id: int
    group_id: int
    kind: str
    title: str
    url: Optional[str] = None
    file_name: Optional[str] = None
    file_size: Optional[int] = None
    content_type: Optional[str] = None


class GroupMessageCreate(BaseModel):
    """A message written by a group member, optionally with a link attachment."""

    content: str = Field(default="", max_length=2000)
    attachment: Optional[GroupAttachmentLink] = None

    @field_validator("content")
    @classmethod
    def strip_content(cls, value: str) -> str:
        """Trim the message text."""
        return value.strip()

    @model_validator(mode="after")
    def require_text_or_attachment(self):
        """Allow an attachment-only message, but never an empty message."""
        if not self.content and self.attachment is None:
            raise ValueError("Escreva uma mensagem ou anexe um material.")
        return self


class GroupMessageOut(BaseModel):
    """A group message with its author, ownership flag and attachments."""

    id: int
    group_id: int
    user_id: int
    author_name: Optional[str] = None
    content: str
    created_at: datetime
    is_own: bool = False
    attachments: List[GroupAttachmentOut] = Field(default_factory=list)


class StudentOut(BaseModel):
    """Academic data of a student that can be seen by other students."""

    id: int
    name: Optional[str] = None
    bio: Optional[str] = None
    academic_level: Optional[str] = None
    subjects: List[str] = Field(default_factory=list)
    interests: List[str] = Field(default_factory=list)
    updated_at: Optional[datetime] = None
    common_subjects: List[str] = Field(default_factory=list)
    common_interests: List[str] = Field(default_factory=list)
    match_count: int = 0


class QuizQuestionCreate(BaseModel):
    """A multiple-choice question with exactly one correct option."""

    prompt: str = Field(min_length=1, max_length=500)
    options: List[str] = Field(min_length=2, max_length=6)
    correct_option: int = Field(ge=0)

    @field_validator("prompt")
    @classmethod
    def strip_prompt(cls, value: str) -> str:
        """Trim the question text and reject blank values."""
        value = value.strip()
        if not value:
            raise ValueError("Informe o enunciado da questão.")
        return value

    @field_validator("options")
    @classmethod
    def clean_options(cls, values: List[str]) -> List[str]:
        """Trim options and reject blank or duplicated alternatives."""
        options: List[str] = []
        seen = set()
        for value in values:
            value = value.strip()
            if not value:
                raise ValueError("Todas as alternativas devem ter texto.")
            if len(value) > 200:
                raise ValueError("Cada alternativa deve ter no máximo 200 caracteres.")
            key = value.casefold()
            if key in seen:
                raise ValueError("As alternativas não podem se repetir.")
            seen.add(key)
            options.append(value)
        return options

    @model_validator(mode="after")
    def validate_correct_option(self):
        """Require the correct option to point to an existing alternative."""
        if self.correct_option >= len(self.options):
            raise ValueError("A alternativa correta não existe nesta questão.")
        return self


class QuizCreate(BaseModel):
    """A questionnaire attached to a study group."""

    title: str = Field(min_length=1, max_length=120)
    questions: List[QuizQuestionCreate] = Field(min_length=1, max_length=20)

    @field_validator("title")
    @classmethod
    def strip_title(cls, value: str) -> str:
        """Trim the title and reject blank values."""
        value = value.strip()
        if not value:
            raise ValueError("Informe o título do questionário.")
        return value


class QuizQuestionOut(BaseModel):
    """A question shown to students; the correct option is kept private."""

    id: int
    position: int
    prompt: str
    options: List[str]


class QuizOut(BaseModel):
    """A questionnaire summary, including the current student's progress."""

    id: int
    group_id: int
    title: str
    creator_name: Optional[str] = None
    created_at: datetime
    question_count: int = 0
    has_answered: bool = False
    my_score: Optional[int] = None


class QuizDetailOut(QuizOut):
    """A questionnaire with its questions, in the order defined by the author."""

    questions: List[QuizQuestionOut] = Field(default_factory=list)


class QuizAnswer(BaseModel):
    """A student's chosen option for one question."""

    question_id: int
    option_index: int = Field(ge=0)


class QuizSubmit(BaseModel):
    """The answers a student sends for a questionnaire."""

    answers: List[QuizAnswer] = Field(min_length=1, max_length=20)


class QuizQuestionResult(BaseModel):
    """Correction feedback for one answered question."""

    question_id: int
    position: int
    prompt: str
    options: List[str]
    selected_option: int
    correct_option: int
    is_correct: bool


class QuizResultOut(BaseModel):
    """The corrected result of a student's submission."""

    questionnaire_id: int
    score: int
    total_questions: int
    submitted_at: datetime
    questions: List[QuizQuestionResult] = Field(default_factory=list)


class QuizRankingEntry(BaseModel):
    """One position of a questionnaire's ranking.

    Tied scores share the same position (competition ranking), so the next
    position accounts for every student ahead of the entry.
    """

    position: int
    user_id: int
    name: str
    score: int
    total_questions: int
    submitted_at: datetime
    is_own: bool = False
