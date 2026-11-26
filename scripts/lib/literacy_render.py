"""문해력 진단평가 PDF 렌더러 (콘텐츠 없음).

회차 내용은 data/assessments/*.json 에만 있다. 새 회차를 만들 때 이 파일은 건드리지 않는다.
서술형(type: "short") 문항은 학생용에 답안 줄을, 교사용에 채점 기준을 출력한다.
"""

from __future__ import annotations

import re
from collections import Counter
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    BaseDocTemplate,
    Frame,
    KeepTogether,
    PageBreak,
    PageTemplate,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
)

FONT_REGULAR = Path(r"C:\Windows\Fonts\malgun.ttf")
FONT_BOLD = Path(r"C:\Windows\Fonts\malgunbd.ttf")

NAVY = colors.HexColor("#183A5A")
DARK = colors.HexColor("#1E252B")
GRAY = colors.HexColor("#59636B")
LINE = colors.HexColor("#AAB5BD")
TINT = colors.HexColor("#F6F8F9")
HEAD = colors.HexColor("#EAF0F4")

CONTENT_WIDTH = A4[0] - 31 * mm
SHORT_ANSWER_LINES = 3


def register_fonts() -> None:
    if not FONT_REGULAR.exists() or not FONT_BOLD.exists():
        raise FileNotFoundError("맑은 고딕 글꼴을 찾을 수 없습니다.")
    pdfmetrics.registerFont(TTFont("Malgun", str(FONT_REGULAR)))
    pdfmetrics.registerFont(TTFont("MalgunBold", str(FONT_BOLD)))


def styles() -> dict:
    base = getSampleStyleSheet()

    def st(name, parent, font, size, leading, color=DARK, **kw):
        return ParagraphStyle(
            name, parent=base[parent], fontName=font, fontSize=size,
            leading=leading, textColor=color, wordWrap="CJK", **kw,
        )

    return {
        "title": st("title", "Title", "MalgunBold", 17.2, 20.5, NAVY, alignment=TA_LEFT, spaceAfter=2.5 * mm),
        "meta": st("meta", "Normal", "Malgun", 8.0, 10.0, GRAY),
        "section": st("section", "Heading2", "MalgunBold", 12.0, 14.0, NAVY, spaceAfter=1.7 * mm),
        "passage": st("passage", "BodyText", "Malgun", 8.25, 12.25, alignment=TA_LEFT, spaceAfter=1.8 * mm),
        "direction": st("direction", "BodyText", "MalgunBold", 7.8, 9.5, GRAY),
        "qstem": st("qstem", "BodyText", "MalgunBold", 8.2, 10.7, spaceAfter=0.6 * mm),
        "option": st("option", "BodyText", "Malgun", 7.65, 9.45),
        "small": st("small", "BodyText", "Malgun", 7.2, 9.0, GRAY),
        "teacher_head": st("teacher_head", "Heading3", "MalgunBold", 9.0, 11.2, NAVY),
        "teacher_body": st("teacher_body", "BodyText", "Malgun", 7.7, 10.4),
        "center": st("center", "BodyText", "Malgun", 8.0, 10.0, alignment=TA_CENTER),
        "write_prompt": st("write_prompt", "BodyText", "MalgunBold", 9.0, 12.3),
    }


def _boxed(rows, *, header=False, bg=None, pad=(6.5, 2.6, 0.6)):
    left, top, bottom = pad
    t = Table(rows, colWidths=[CONTENT_WIDTH], hAlign="LEFT")
    style = [
        ("BOX", (0, 0), (-1, -1), 0.5, LINE),
        ("LEFTPADDING", (0, 0), (-1, -1), left),
        ("RIGHTPADDING", (0, 0), (-1, -1), left),
        ("TOPPADDING", (0, 0), (-1, -1), top),
        ("BOTTOMPADDING", (0, 0), (-1, -1), bottom),
    ]
    if bg:
        style.append(("BACKGROUND", (0, 0), (-1, -1), bg))
    if header:
        style.append(("BACKGROUND", (0, 0), (-1, 0), HEAD))
    t.setStyle(TableStyle(style))
    return t


def _grid(rows, widths, *, valign="MIDDLE", head_bg=HEAD, pad=3.3):
    t = Table(rows, colWidths=widths)
    t.setStyle(TableStyle([
        ("BOX", (0, 0), (-1, -1), 0.55, colors.HexColor("#9AA7B0")),
        ("INNERGRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#C5CDD2")),
        ("BACKGROUND", (0, 0), (-1, 0), head_bg),
        ("VALIGN", (0, 0), (-1, -1), valign),
        ("TOPPADDING", (0, 0), (-1, -1), pad),
        ("BOTTOMPADDING", (0, 0), (-1, -1), pad),
    ]))
    return t


def _answer_lines(count: int, height: float = 7.6 * mm):
    t = Table([[""] for _ in range(count)], colWidths=[CONTENT_WIDTH],
              rowHeights=[height] * count)
    t.setStyle(TableStyle([
        ("LINEBELOW", (0, 0), (-1, -1), 0.35, colors.HexColor("#B9C2C8")),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
    ]))
    return t


def _doc(path: Path, footer_label: str):
    doc = BaseDocTemplate(
        str(path), pagesize=A4,
        leftMargin=13.5 * mm, rightMargin=13.5 * mm,
        topMargin=12.5 * mm, bottomMargin=15 * mm,
        title=footer_label, author="문해력 진단평가 제작 기준서",
    )

    def footer(canvas, d):
        canvas.saveState()
        canvas.setStrokeColor(colors.HexColor("#D1D7DC"))
        canvas.setLineWidth(0.35)
        canvas.line(14 * mm, 11.5 * mm, A4[0] - 14 * mm, 11.5 * mm)
        canvas.setFont("Malgun", 7)
        canvas.setFillColor(colors.HexColor("#68737C"))
        canvas.drawString(14 * mm, 7.5 * mm, footer_label)
        canvas.drawRightString(A4[0] - 14 * mm, 7.5 * mm, str(d.page))
        canvas.restoreState()

    frame = Frame(doc.leftMargin, doc.bottomMargin, doc.width, doc.height,
                  leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)
    doc.addPageTemplates([PageTemplate(id="main", frames=[frame], onPage=footer)])
    return doc


def passage_box(section, st):
    return _boxed([[Paragraph(p, st["passage"])] for p in section["paragraphs"]], bg=TINT)


def question_block(q, st, *, show_answer=False):
    rows = [[Paragraph(f"<font color='#183A5A'><b>{q['n']}.</b></font> {q['stem']}", st["qstem"])]]
    if q.get("type") == "short":
        body = _answer_lines(SHORT_ANSWER_LINES, 6.6 * mm)
        if show_answer:
            body = Paragraph(f"<b>채점</b>  {q.get('rubric', '')}", st["teacher_body"])
        rows.append([body])
    else:
        for idx, opt in enumerate(q["options"], 1):
            mark = "  <font color='#A32626'><b>✓ 정답</b></font>" if show_answer and idx == q["answer"] else ""
            rows.append([Paragraph(f"{idx}. {opt}{mark}", st["option"])])
    t = Table(rows, colWidths=[CONTENT_WIDTH], hAlign="LEFT")
    t.setStyle(TableStyle([
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
        ("TOPPADDING", (0, 0), (-1, -1), 0),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 1.4),
    ]))
    return KeepTogether([t, Spacer(1, 1.8 * mm)])


def _student_header(doc_data, st):
    info = Table([
        [Paragraph("학교 ____________________", st["meta"]),
         Paragraph("학년 ____  반 ____  번호 ____", st["meta"]),
         Paragraph("이름 ____________________", st["meta"])],
        [Paragraph(f"총 {_total(doc_data)}문항", st["meta"]),
         Paragraph(f"권장 시간 {doc_data.get('recommendedMinutes', 50)}분", st["meta"]),
         Paragraph("객관식은 알맞은 번호에 표시하세요.", st["meta"])],
    ], colWidths=[54 * mm, 58 * mm, 68 * mm])
    info.setStyle(TableStyle([
        ("BOX", (0, 0), (-1, -1), 0.45, LINE),
        ("INNERGRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#D4DADF")),
        ("BACKGROUND", (0, 0), (-1, 0), TINT),
        ("LEFTPADDING", (0, 0), (-1, -1), 4),
        ("RIGHTPADDING", (0, 0), (-1, -1), 4),
        ("TOPPADDING", (0, 0), (-1, -1), 3),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]))
    return [Paragraph(doc_data["title"], st["title"]), info, Spacer(1, 2.4 * mm)]


def _total(doc_data) -> int:
    return sum(len(p["questions"]) for p in doc_data["passages"]) + len(doc_data["writing"])


def _footer_label(doc_data) -> str:
    edition = doc_data.get("edition")
    return f"{doc_data['title']} · {edition}" if edition else doc_data["title"]


def build_student(doc_data, st, out_path: Path) -> None:
    story = []
    for idx, section in enumerate(doc_data["passages"]):
        if idx == 0:
            story.extend(_student_header(doc_data, st))
        story.append(Paragraph(
            f"{section['area']} · {section['title']} "
            f"<font size='8' color='#68737C'>({section['range']})</font>", st["section"]))
        story.append(Paragraph("다음 글을 읽고 물음에 답하세요.", st["direction"]))
        story.append(Spacer(1, 1 * mm))
        story.append(passage_box(section, st))
        story.append(Spacer(1, 2.1 * mm))
        for q in section["questions"]:
            story.append(question_block(q, st))
        story.append(PageBreak())

    first, last = doc_data["writing"][0]["n"], doc_data["writing"][-1]["n"]
    story.append(Paragraph(f"글쓰기 · {first}~{last}번", st["title"]))
    story.append(Paragraph(
        "지문에 근거하여 자신의 생각을 문장으로 쓰세요. "
        "맞춤법보다 내용의 분명함과 근거의 연결을 먼저 봅니다.", st["direction"]))
    story.append(Spacer(1, 2.5 * mm))
    for i, item in enumerate(doc_data["writing"]):
        story.append(Paragraph(f"{item['n']}. {item['title']}", st["section"]))
        story.append(Paragraph(item["prompt"], st["write_prompt"]))
        story.append(Spacer(1, 1.5 * mm))
        story.append(_answer_lines(item.get("lines", 8), 8.2 * mm if i == 0 else 7.6 * mm))
        if i < len(doc_data["writing"]) - 1:
            story.append(Spacer(1, 5 * mm))
    _doc(out_path, _footer_label(doc_data)).build(story)


def build_teacher(doc_data, st, out_path: Path) -> None:
    story = [Paragraph(f"{doc_data['title']} · 교사용", st["title"])]
    story.append(Paragraph(
        "정답 및 해설. 오답은 지문의 소재와 형식을 유지한 채 주체·원인·조건·범위·순서 중 "
        "한 요소만 바꾸어 설계했습니다.", st["direction"]))
    story.append(Spacer(1, 3 * mm))

    all_q = [q for p in doc_data["passages"] for q in p["questions"]]
    header = [Paragraph(x, st["center"]) for x in ("문항", "정답", "난이도", "평가 요소")] * 2
    rows = [header]
    half = (len(all_q) + 1) // 2
    for i in range(half):
        row = []
        for q in (all_q[i], all_q[i + half] if i + half < len(all_q) else None):
            if q is None:
                row += [Paragraph("", st["center"])] * 4
                continue
            ans = "서술형" if q.get("type") == "short" else str(q["answer"])
            row += [Paragraph(str(q["n"]), st["center"]),
                    Paragraph(ans, st["center"]),
                    Paragraph(q.get("level", "-"), st["center"]),
                    Paragraph(q["skill"], st["small"])]
        rows.append(row)
    story.append(_grid(rows, [12 * mm, 11 * mm, 14 * mm, 52 * mm] * 2))
    story.append(Spacer(1, 4 * mm))

    counts = Counter(q["answer"] for q in all_q if q.get("type", "choice") == "choice")
    dist = " · ".join(f"{k}번 {counts.get(k, 0)}개" for k in range(1, 6))
    story.append(Paragraph(f"<b>정답 위치 분포</b>  {dist}", st["teacher_body"]))
    story.append(Spacer(1, 3 * mm))

    wrows = [[Paragraph(x, st["center"]) for x in ("문항", "채점 기준", "답안 확인 포인트")]]
    for item in doc_data["writing"]:
        wrows.append([Paragraph(str(item["n"]), st["center"]),
                      Paragraph(item["rubric"], st["small"]),
                      Paragraph(item.get("guide", ""), st["small"])])
    story.append(_grid(wrows, [14 * mm, 63 * mm, 95 * mm], valign="TOP",
                       head_bg=colors.HexColor("#F2F5F7"), pad=4))
    story.append(PageBreak())

    for idx, section in enumerate(doc_data["passages"]):
        story.append(Paragraph(f"{section['area']} · {section['title']} 정답과 해설", st["title"]))
        story.append(passage_box(section, st))
        story.append(Spacer(1, 2.5 * mm))
        for q in section["questions"]:
            ans = "서술형" if q.get("type") == "short" else f"정답 {q['answer']}"
            detail = f"<b>근거</b>  {q['evidence']}"
            if q.get("explain"):
                detail += f"<br/><b>해설</b>  {q['explain']}"
            if q.get("rubric"):
                detail += f"<br/><b>채점</b>  {q['rubric']}"
            box = _boxed([
                [Paragraph(f"{q['n']}번 · {ans} · {q['skill']}", st["teacher_head"])],
                [Paragraph(detail, st["teacher_body"])],
            ], header=True, pad=(5.5, 3.2, 3.2))
            story.append(KeepTogether([box, Spacer(1, 2.1 * mm)]))
        if idx < len(doc_data["passages"]) - 1:
            story.append(PageBreak())
    _doc(out_path, _footer_label(doc_data) + " · 교사용").build(story)


def page_count(pdf_path: Path) -> int:
    try:
        from pypdf import PdfReader
        return len(PdfReader(str(pdf_path)).pages)
    except Exception:
        return -1


def text_extract_ok(pdf_path: Path, required: list[str]) -> tuple[bool, int]:
    try:
        from pypdf import PdfReader
        text = "\n".join((p.extract_text() or "") for p in PdfReader(str(pdf_path)).pages)
        flat = re.sub(r"\s+", "", text)
        return all(re.sub(r"\s+", "", x) in flat for x in required), len(flat)
    except Exception:
        return False, 0
