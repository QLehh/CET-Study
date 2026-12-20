"""与 frontend/mock/plan.js 共用同一分配口径。"""
from datetime import date as CalendarDate
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

SECTIONS = ("listening", "reading", "writing")
Count = Annotated[int, Field(ge=0, le=9007199254740991)]
Triple = Annotated[list[Count], Field(min_length=3, max_length=3)]
Text = Annotated[str, Field(min_length=1, max_length=300)]


class StrictModel(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", str_strip_whitespace=True)


class Card(StrictModel):
    id: Count | Annotated[str, Field(min_length=1, max_length=128)]
    section: Literal["listening", "reading", "writing"]
    seconds: int = Field(gt=0, le=86400)
    overdue: bool


class PlanInput(StrictModel):
    date: str = Field(pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
    exam: Literal["cet4", "cet6"]
    minutes: int = Field(ge=0, le=1440)
    target: Triple | None = None
    scores: Triple | None = None
    errors: Triple
    due: list[Card]
    custom: Triple | None = None
    reviewFirst: bool = True
    mode: Literal["rule", "ai"] = "rule"

    @field_validator("date")
    @classmethod
    def valid_date(cls, value):
        CalendarDate.fromisoformat(value)
        return value

    @field_validator("scores", "target")
    @classmethod
    def valid_scores(cls, values, info):
        if values is not None:
            if any(v > limit for v, limit in zip(values, (249, 249, 212))):
                raise ValueError("分项分数超出范围")
            if info.field_name == "target" and not sum(values):
                raise ValueError("目标总分必须大于零")
        return values

    @field_validator("due")
    @classmethod
    def unique_cards(cls, cards):
        if len({str(c.id) for c in cards}) != len(cards):
            raise ValueError("到期笔记重复")
        return cards

    @model_validator(mode="after")
    def valid_custom(self):
        if self.custom is not None and (self.mode == "ai" or sum(self.custom) != self.minutes):
            raise ValueError("手调时长与预算或模式冲突")
        return self


class Suggestion(StrictModel):
    minutes: Triple
    reason: Text
    exercises: list[Text] = Field(min_length=3, max_length=3)


def distribute(minutes, weights, overdue, gaps):
    """保底后按最大余数法分配五分钟块，平局时优先照顾逾期卡。"""
    def tie(i):
        return -overdue[i], -(gaps[i] or 0), i

    order = sorted(range(3), key=lambda i: (-weights[i], tie(i)))
    amounts = [0, 0, 0]
    for i in order:
        amounts[i] = min(5, minutes)
        minutes -= amounts[i]
    blocks, tail = divmod(minutes, 5)
    amounts[order[0]] += tail
    if not any(weights):
        weights = [1, 1, 1]
    shares = [divmod(blocks * w, sum(weights)) for w in weights]
    for i, (whole, _) in enumerate(shares):
        amounts[i] += whole * 5
    left = blocks - sum(whole for whole, _ in shares)
    order.sort(key=lambda i: (-shares[i][1], tie(i)))
    for i in order[:left]:
        amounts[i] += 5
    return amounts


def allocate(data: PlanInput, suggestion: Suggestion | None = None):
    gaps = [None] * 3
    if data.target and data.scores:
        gaps = [max(0, t - s) for t, s in zip(data.target, data.scores)]
    weights = [(g or 0) + 2 * min(e, 5) for g, e in zip(gaps, data.errors)]
    groups = [[c for c in data.due if c.section == name] for name in SECTIONS]
    amounts = suggestion.minutes if suggestion else data.custom
    if amounts is None:
        overdue = [sum(c.overdue for c in cards) for cards in groups]
        amounts = distribute(data.minutes, weights, overdue, gaps)

    source = "ai" if suggestion else "manual" if data.custom is not None else "rule"
    rows = []
    for i, (name, cards, minutes) in enumerate(zip(SECTIONS, groups, amounts)):
        limit = (minutes if data.reviewFirst else minutes // 2) * 60
        seconds = 0
        ids = []
        # 依次尝试整卡，跳过装不下的卡，最后按板块向上取整。
        for card in cards:
            if seconds + card.seconds <= limit:
                seconds += card.seconds
                ids.append(card.id)
        review = (seconds + 59) // 60
        row = dict(id=name, minutes=minutes, reviewMinutes=review, practiceMinutes=minutes - review,
                   ids=ids, overflow=len(cards) - len(ids), gap=gaps[i], weight=weights[i])
        if suggestion:
            row["exercise"] = suggestion.exercises[i] if minutes > review else ""
        rows.append(row)
    result = dict(source=source, minutes=data.minutes, sections=rows)
    if suggestion:
        result["reason"] = suggestion.reason
    return result
