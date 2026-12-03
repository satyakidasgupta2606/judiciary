"""'Save to PDF' rendering for chat turns and judgement analyses (reportlab).

LLM output is markdown; reportlab's Paragraph understands a few HTML-like tags
only, so a practical markdown subset (**bold**, *italic*, headings, bullets) is
converted first. Source text is XML-escaped before any tag is added, so it
cannot inject markup of its own.
"""

from __future__ import annotations

import re
from io import BytesIO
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
