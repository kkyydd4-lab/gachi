"""문항 검수표를 대체하는 자동 검증기.

reference/문해력_진단평가_문항검수표_*.md 의 항목 가운데 기계로 판정 가능한 것은 전부 여기서 검사한다.
사람이 판단해야 하는 항목(오답이 그럴듯한가, 재독을 유도하는가 등)만 REVIEW 목록으로 출력한다.

  ERROR — 구조 결함. 고치기 전에는 배포하지 않는다.
  WARN  — 품질 편차. 다음 개정에서 손볼 목록으로 남긴다.

    python scripts/build_assessment.py data/assessments/2026-r1-elem34.json --check
"""

from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass, field

from . import assessment_spec as S

TAG_RE = re.compile(r"<[^>]+>")
SENT_RE = re.compile(r"[.!?…]['\"’”]?\s*")


def plain(text: str) -> str:
    return TAG_RE.sub("", text)


def count_chars(text: str) -> int:
    """공백 포함 글자 수. 문단 사이 줄바꿈은 한 칸으로 본다."""
    return len(re.sub(r"\s+", " ", plain(text)).strip())


def split_sentences(text: str) -> list[str]:
    return [s.strip() for s in SENT_RE.split(plain(text)) if s.strip()]


@dataclass
class Result:
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    stats: dict = field(default_factory=dict)

    @property
    def ok(self) -> bool:
        return not self.errors

    def err(self, msg: str) -> None:
        self.errors.append(msg)

    def warn(self, msg: str) -> None:
        self.warnings.append(msg)


REVIEW_ITEMS = [
    "지문을 가리면 발문과 선택지만으로 정답을 고르기 어려운가?",
    "오답 중 최소 2개가 해당 부분을 다시 읽어야 지워지는가?",
    "오답이 대충 읽은 학생에게 그럴듯한가?",
    "정답의 우월성이 분명하고 복수 정답 가능성이 없는가?",
    "사실 오류나 시대·과학 개념 오류가 없는가?",
    "인쇄물에서 글자 잘림·겹침·빈 페이지가 없는가?",
]


def band_for(doc: dict) -> tuple[int, int]:
    """회차의 gradeGroup 에 맞는 지문 분량 기준을 고른다."""
    return S.GRADE_BANDS.get(doc.get("gradeGroup", ""), S.PASSAGE_CHARS)


def validate(doc: dict) -> Result:
    r = Result()
    passages = doc.get("passages", [])
    writing = doc.get("writing", [])
    band = band_for(doc)
    r.stats["passage_chars_band"] = band

    _check_structure(doc, passages, writing, r)
    for p in passages:
        _check_passage(p, r, band)
    _check_questions(passages, r)
    _check_writing(writing, r)
    return r


# --- 구조 -------------------------------------------------------------

def _check_structure(doc, passages, writing, r: Result) -> None:
    if len(passages) != S.PASSAGE_COUNT:
        r.err(f"지문 수 {len(passages)}개 (기준 {S.PASSAGE_COUNT}개)")
    if len(writing) != S.WRITING_COUNT:
        r.err(f"글쓰기 문항 {len(writing)}개 (기준 {S.WRITING_COUNT}개)")

    areas = [p.get("area", "") for p in passages]
    if len(set(areas)) != len(areas):
        r.err(f"지문 분야가 중복됨: {areas}")

    all_q = [q for p in passages for q in p.get("questions", [])]
    numbers = [q.get("n") for q in all_q] + [w.get("n") for w in writing]
    if numbers != list(range(1, len(numbers) + 1)):
        r.err(f"문항 번호가 1..{len(numbers)} 연속이 아님: {numbers}")

    r.stats["total"] = len(numbers)
    r.stats["objective"] = sum(1 for q in all_q if q.get("type", "choice") == "choice")
    r.stats["expression"] = sum(1 for q in all_q if q.get("type") == "short")


# --- 지문 -------------------------------------------------------------

def _check_passage(p: dict, r: Result, band: tuple[int, int]) -> None:
    label = f"[{p.get('area', '?')}·{p.get('title', '?')}]"
    paras = p.get("paragraphs", [])
    body = " ".join(paras)

    chars = count_chars(body)
    lo, hi = band
    if not lo <= chars <= hi:
        r.err(f"{label} 지문 {chars}자 (기준 {lo}~{hi}자, 공백 포함)")

    plo, phi = S.PASSAGE_PARAGRAPHS
    if not plo <= len(paras) <= phi:
        r.err(f"{label} 문단 {len(paras)}개 (기준 {plo}~{phi}개)")

    sents = split_sentences(body)
    slo, shi = S.PASSAGE_SENTENCES
    if not slo <= len(sents) <= shi:
        r.warn(f"{label} 문장 {len(sents)}개 (기준 {slo}~{shi}개)")

    long_sents = [s for s in sents if len(s) > S.SENTENCE_CHARS_MAX]
    if len(long_sents) > S.LONG_SENTENCES_MAX:
        longest = max(long_sents, key=len)
        r.warn(
            f"{label} {S.SENTENCE_CHARS_MAX}자 초과 문장 {len(long_sents)}개 "
            f"(권장 {S.LONG_SENTENCES_MAX}개 이하, 최장 {len(longest)}자: “{longest[:24]}…”)"
        )

    qs = p.get("questions", [])
    if len(qs) != S.QUESTIONS_PER_PASSAGE:
        r.err(f"{label} 문항 {len(qs)}개 (기준 {S.QUESTIONS_PER_PASSAGE}개)")

    short_n = sum(1 for q in qs if q.get("type") == "short")
    if short_n > S.EXPRESSION_PER_PASSAGE:
        r.err(f"{label} 지문 사이에 서술형 {short_n}문항 — 서술형은 맨 뒤 글쓰기 2문항뿐이다")

    skills = [q.get("skill") for q in qs if q.get("skill")]
    if len(set(skills)) < len(skills):
        r.err(f"{label} 같은 평가 요소를 두 번 이상 측정함: {skills}")

    areas = [q.get("area") for q in qs if q.get("area")]
    if len(areas) == len(qs) and sorted(areas) != sorted(S.SKILL_AREAS):
        missing = [a for a in S.SKILL_AREAS if a not in areas]
        dup = sorted({a for a in areas if areas.count(a) > 1})
        r.err(f"{label} 다섯 기능을 한 번씩 덮지 않음 — 빠짐 {missing}, 중복 {dup}")

    linked = sum(1 for q in qs if q.get("linked"))
    if linked < S.LINKED_QUESTIONS_MIN:
        r.warn(
            f"{label} 두 문장/두 문단 연결 문항 {linked}개 "
            f"(기준 {S.LINKED_QUESTIONS_MIN}개, 문항에 linked: true 로 표시)"
        )


# --- 문항·선택지 ------------------------------------------------------

def _check_questions(passages, r: Result) -> None:
    all_q = [q for p in passages for q in p.get("questions", [])]
    choice = [q for q in all_q if q.get("type", "choice") == "choice"]

    for q in all_q:
        n = q.get("n")
        if not q.get("stem", "").strip():
            r.err(f"{n}번 발문 없음")
        if not q.get("skill"):
            r.err(f"{n}번 평가 요소(skill) 없음")
        if q.get("area") and q["area"] not in S.SKILL_AREAS:
            r.err(f"{n}번 area '{q['area']}' 가 표준 5영역에 없음")
        if not q.get("evidence", "").strip():
            r.err(f"{n}번 정답 근거(evidence) 없음")
        if S.LEVEL_BASIC_MUST_NOT_LINK and q.get("level") == "기본" and q.get("linked"):
            r.warn(f"{n}번 난이도 '기본'인데 linked — 기본은 한 문장 안에서 풀려야 한다")

        if q.get("type") == "short":
            if not q.get("rubric"):
                r.err(f"{n}번 서술형 채점 기준(rubric) 없음")
            continue

        _check_options(q, r)

    _check_answer_distribution(choice, r)
    _check_absolute_signal(choice, r)
    _check_difficulty(all_q, r)


def _check_options(q, r: Result) -> None:
    n, opts, ans = q.get("n"), q.get("options", []), q.get("answer")
    if len(opts) != S.OPTIONS_PER_QUESTION:
        r.err(f"{n}번 선택지 {len(opts)}개 (기준 {S.OPTIONS_PER_QUESTION}개)")
        return
    if not isinstance(ans, int) or not 1 <= ans <= len(opts):
        r.err(f"{n}번 정답 번호 이상: {ans}")
        return

    norm = [re.sub(r"\s", "", plain(o)) for o in opts]
    if len(set(norm)) != len(norm):
        r.err(f"{n}번 동일한 선택지가 있음")

    lens = [len(plain(o)) for o in opts]
    spread = max(lens) - min(lens)
    if spread > S.OPTION_LEN_SPREAD_MAX:
        r.warn(f"{n}번 선택지 길이 편차 {spread}자 (권장 {S.OPTION_LEN_SPREAD_MAX}자 이하) {lens}")

    runner_up = sorted(lens, reverse=True)[1]
    if lens[ans - 1] == max(lens) and lens[ans - 1] - runner_up >= S.ANSWER_LONGEST_MARGIN:
        r.warn(
            f"{n}번 정답({ans}번)이 차순위보다 {lens[ans - 1] - runner_up}자 길다 "
            f"— 길이가 정답 단서가 됨 {lens}"
        )


def _check_answer_distribution(choice, r: Result) -> None:
    if not choice:
        return
    counts = Counter(q["answer"] for q in choice)
    for k in range(1, S.OPTIONS_PER_QUESTION + 1):
        counts.setdefault(k, 0)
    if max(counts.values()) - min(counts.values()) > 1:
        r.err(f"정답 번호 분포 불균등: {dict(sorted(counts.items()))}")
    r.stats["answer_distribution"] = dict(sorted(counts.items()))

    run, prev = 1, None
    for q in choice:
        a = q["answer"]
        run = run + 1 if a == prev else 1
        if run > S.MAX_SAME_ANSWER_RUN:
            r.err(f"{q['n']}번까지 같은 정답 번호 {a}가 {run}번 연속됨")
        prev = a


def _check_absolute_signal(choice, r: Result) -> None:
    """극단어가 '들어 있으면 오답'이라는 규칙이 성립해 버리는지 평가 전체에서 본다."""
    marked_wrong = marked_right = 0
    for q in choice:
        for i, o in enumerate(q.get("options", []), 1):
            if any(w in plain(o) for w in S.ABSOLUTE_WORDS):
                if i == q["answer"]:
                    marked_right += 1
                else:
                    marked_wrong += 1
    if marked_wrong >= S.ABSOLUTE_SIGNAL_MIN and marked_right == 0:
        r.warn(
            f"극단 표현이 든 선택지 {marked_wrong}개가 모두 오답 — "
            "요령으로 지워진다. 일부는 정답 쪽에도 지문 근거와 함께 두거나 표현을 다듬을 것"
        )


def _check_difficulty(all_q, r: Result) -> None:
    got = Counter(q.get("level") for q in all_q if q.get("level"))
    if not got:
        r.warn("문항 난이도(level: 기본/보통/도전) 미표기")
        return
    total = sum(got.values())
    for name, ratio in S.DIFFICULTY_RATIO.items():
        want = round(ratio * total)
        if abs(got.get(name, 0) - want) > S.DIFFICULTY_TOLERANCE:
            r.warn(f"난이도 '{name}' {got.get(name, 0)}문항 (기준 {want}±{S.DIFFICULTY_TOLERANCE})")
    r.stats["difficulty"] = dict(got)


# --- 글쓰기 -----------------------------------------------------------

def _check_writing(writing, r: Result) -> None:
    for w in writing:
        n = w.get("n")
        prompt = plain(w.get("prompt", ""))
        if not re.search(r"\d\s*[~-]\s*\d\s*문장", prompt):
            r.err(f"{n}번 글쓰기에 분량 조건(예: 4~5문장)이 없음")
        if not re.search(r"근거|사례|까닭|이유", prompt):
            r.err(f"{n}번 글쓰기에 지문 근거 사용 조건이 없음")
        if not w.get("rubric"):
            r.err(f"{n}번 글쓰기 채점 기준(rubric) 없음")


def format_report(r: Result) -> str:
    out = [f"  ERROR  {e}" for e in r.errors]
    out += [f"  WARN   {w}" for w in r.warnings]
    if not out:
        out.append("  지적 사항 없음")
    out += ["", f"  통계: {r.stats}", "", "  사람이 확인할 항목:"]
    out += [f"    - {x}" for x in REVIEW_ITEMS]
    return "\n".join(out)
