"""'Save to PDF' rendering for chat turns and judgement analyses (reportlab).

LLM output is markdown; reportlab's Paragraph understands a few HTML-like tags
only, so a practical markdown subset (**bold**, *italic*, headings, bullets) is
converted first. Source text is XML-escaped before any tag is added, so it
cannot inject markup of its own.
"""

from __future__ import annotations

import re
from io import BytesIO
from typing import Any
from xml.sax.saxutils import escape

from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer

_BOLD_RE = re.compile(r"\*\*(.+?)\*\*")
_ITALIC_RE = re.compile(r"(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)")
_HEADING_RE = re.compile(r"^(#{1,6})\s+(.*)")
_BULLET_RE = re.compile(r"^[\*\-]\s+(.*)")


def _format_inline(text: str) -> str:
    escaped = escape(text)
    escaped = _BOLD_RE.sub(r"<b>\1</b>", escaped)
    return _ITALIC_RE.sub(r"<i>\1</i>", escaped)


def convert_markdown_to_flowable(text: str) -> str:
    out: list[str] = []
    for raw in (text or "").split("\n"):
        line = raw.strip()
        if not line:
            out.append("")
        elif m := _HEADING_RE.match(line):
            out.append(f"<b>{_format_inline(m.group(2))}</b>")
        elif m := _BULLET_RE.match(line):
            out.append(f"•  {_format_inline(m.group(1))}")
        else:
            out.append(_format_inline(line))
    return "<br/>".join(out)


def _build_pdf(story_parts: list[tuple[str, str]], title: str, subtitle: str) -> bytes:
    buffer = BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=letter, topMargin=54, bottomMargin=54, leftMargin=54, rightMargin=54)
    styles = getSampleStyleSheet()
    story: list[object] = [
        Paragraph(escape(title), styles["Title"]),
        Spacer(1, 6),
        Paragraph(subtitle, styles["Normal"]),
    ]
    for heading, body in story_parts:
        story.append(Spacer(1, 14))
        if heading:
            story.append(Paragraph(escape(heading), styles["Heading2"]))
        story.append(Paragraph(convert_markdown_to_flowable(body), styles["Normal"]))
    doc.build(story)
    return buffer.getvalue()


def render_turn_pdf(*, case_block: str, model_label: str, question: str, answer: str, generated_at: str) -> bytes:
    subtitle = f"Generated: {escape(generated_at or '—')} &nbsp;|&nbsp; Model: {escape(model_label or '—')}"
    return _build_pdf(
        [("Case Details", case_block), ("Judge's Query", question), ("Assistant's Response", answer)],
        "Assistance to Judges/Lawyers — Query & Response",
        subtitle,
    )


def render_analysis_pdf(*, judgement_filename: str, model_label: str, created_at: str, text: str) -> bytes:
    subtitle = (
        f"Judgement: {escape(judgement_filename or '—')}<br/>"
        f"Generated: {escape(created_at or '—')} &nbsp;|&nbsp; Model: {escape(model_label or '—')}"
    )
    return _build_pdf([("", text)], "Judgement Analysis", subtitle)


def _table_rows(lines: list[str]) -> list[list[str]]:
    rows = []
    for line in lines:
        cells = [cell.strip() for cell in line.strip().strip("|").split("|")]
        if all(re.fullmatch(r":?-{2,}:?", cell) for cell in cells if cell):
            continue  # the |---|---| line under the header
        rows.append(cells)
    return rows


def _section_flowables(text: str, styles: Any) -> list[object]:
    """A section's markdown: paragraphs, headings, bullets, and pipe tables as real tables."""
    from reportlab.lib import colors
    from reportlab.platypus import Table, TableStyle

    body = styles["WritBody"]
    flowables: list[object] = []
    lines = (text or "").split("\n")
    index = 0
    while index < len(lines):
        line = lines[index].rstrip()
        if line.strip().startswith("|"):
            block = []
            while index < len(lines) and lines[index].strip().startswith("|"):
                block.append(lines[index])
                index += 1
            rows = _table_rows(block)
            width = max(len(row) for row in rows)
            data = [[Paragraph(_format_inline(cell), body) for cell in row + [""] * (width - len(row))] for row in rows]
            table = Table(data, repeatRows=1, hAlign="LEFT")
            table.setStyle(
                TableStyle(
                    [
                        ("GRID", (0, 0), (-1, -1), 0.5, colors.black),
                        ("VALIGN", (0, 0), (-1, -1), "TOP"),
                        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#eeeeee")),
                    ]
                )
            )
            flowables += [table, Spacer(1, 8)]
            continue
        stripped = line.strip()
        if not stripped:
            index += 1
            continue
        if m := _HEADING_RE.match(stripped):
            flowables.append(Paragraph(f"<b>{_format_inline(m.group(2))}</b>", body))
        elif m := _BULLET_RE.match(stripped):
            flowables.append(Paragraph(f"•&nbsp;&nbsp;{_format_inline(m.group(1))}", body))
        else:
            flowables.append(Paragraph(_format_inline(stripped), body))
        flowables.append(Spacer(1, 6))
        index += 1
    return flowables


def render_writ_petition_pdf(title: str, sections: list[tuple[str, str]]) -> bytes:
    """The writ petition: each section on its own page(s), headed, in a court-style serif type."""
    from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.platypus import PageBreak

    buffer = BytesIO()
    doc = SimpleDocTemplate(
        buffer, pagesize=A4, topMargin=72, bottomMargin=72, leftMargin=90, rightMargin=72, title=title
    )
    styles = getSampleStyleSheet()
    styles.add(
        ParagraphStyle(
            "WritBody", parent=styles["Normal"], fontName="Times-Roman", fontSize=12, leading=18, alignment=TA_JUSTIFY
        )
    )
    heading = ParagraphStyle(
        "WritHeading", parent=styles["Heading2"], fontName="Times-Bold", fontSize=13, alignment=TA_CENTER, spaceAfter=12
    )
    story: list[object] = []
    for number, (section_title, text) in enumerate(sections):
        if number:
            story.append(PageBreak())
        story.append(Paragraph(escape(section_title.upper()), heading))
        story.extend(_section_flowables(text, styles))
    doc.build(story)
    return buffer.getvalue()
