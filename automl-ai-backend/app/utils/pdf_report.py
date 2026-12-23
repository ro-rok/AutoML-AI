from xml.sax.saxutils import escape

from reportlab.graphics.charts.barcharts import VerticalBarChart
from reportlab.graphics.shapes import Drawing
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.units import inch
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer,
    KeepTogether, Table, TableStyle
)


class PDFReport:
    def __init__(self, filename: str, title: str = "AutoML-AI Report"):
        self.filename = filename
        self.doc = SimpleDocTemplate(
            filename, pagesize=LETTER,
            rightMargin=40, leftMargin=40,
            topMargin=60, bottomMargin=60
        )
        # Base style sheet
        self.styles = getSampleStyleSheet()
        # Add custom styles (avoid name conflicts)
        self.styles.add(ParagraphStyle(
            name="CustomTitle", fontSize=20, leading=24,
            alignment=1, textColor=colors.HexColor("#003366")
        ))
        self.styles.add(ParagraphStyle(
            name="SectionHeading", fontSize=14, leading=18,
            spaceBefore=12, spaceAfter=4, keepWithNext=1, textColor=colors.HexColor("#004C99")
        ))
        self.styles.add(ParagraphStyle(
            name="SectionBody", fontSize=10, leading=14
        ))
        # splitLongWords lets long column names wrap inside their cell
        self.styles.add(ParagraphStyle(
            name="Cell", fontSize=9, leading=11, splitLongWords=1
        ))
        self.styles.add(ParagraphStyle(
            name="HeadCell", parent=self.styles["Cell"],
            fontName="Helvetica-Bold", textColor=colors.whitesmoke
        ))
        self.elements = []
        self._add_title(title)

    def _add_title(self, text: str):
        self.elements.append(Paragraph(escape(str(text)), self.styles["CustomTitle"]))
        self.elements.append(Spacer(1, 0.2 * inch))

    def add_section(self, heading: str, body: str = None):
        self.elements.append(Paragraph(escape(str(heading)), self.styles["SectionHeading"]))
        if body:
            body = escape(body).replace("\n", "<br/>")
            self.elements.append(Paragraph(body, self.styles["SectionBody"]))
            self.elements.append(Spacer(1, 0.15 * inch))

    def add_note(self, text: str):
        self.elements.append(Paragraph(escape(text), self.styles["Cell"]))
        self.elements.append(Spacer(1, 0.1 * inch))

    def add_table(self, data: list, col_widths: list = None):
        cells = [
            [Paragraph(escape(str(value)), self.styles["Cell" if i else "HeadCell"]) for value in row]
            for i, row in enumerate(data)
        ]
        tbl = Table(cells, colWidths=col_widths, repeatRows=1, hAlign="LEFT")
        tbl.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#004C99")),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("GRID", (0, 0), (-1, -1), 0.5, colors.lightgrey),
        ]))
        self.elements.append(tbl)
        self.elements.append(Spacer(1, 0.15 * inch))

    def add_histogram(self, title: str, counts: list, bin_starts: list):
        """Bar chart of how many rows fall in each range. `bin_starts` label the ranges."""
        # A heading just before the chart has to move with it; keepWithNext does not reach into a group
        before = [self.elements.pop()] if getattr(self.elements[-1], "style", None) is self.styles["SectionHeading"] else []
        drawing = Drawing(500, 130)
        chart = VerticalBarChart()
        chart.x, chart.y, chart.width, chart.height = 50, 25, 440, 95
        chart.data = [counts]
        chart.categoryAxis.categoryNames = bin_starts
        chart.categoryAxis.labels.fontSize = chart.valueAxis.labels.fontSize = 7
        chart.valueAxis.valueMin = 0
        chart.valueAxis.labelTextFormat = "%d"
        chart.bars[0].fillColor = colors.HexColor("#004C99")
        chart.bars[0].strokeColor = None
        chart.barWidth, chart.groupSpacing = 10, 1
        drawing.add(chart)
        self.elements.append(KeepTogether(before + [
            Paragraph(
                f"<b>{escape(str(title))}</b>: rows in each range, labelled by where the range starts",
                self.styles["Cell"],
            ),
            drawing,
            Spacer(1, 0.1 * inch),
        ]))

    def build(self):
        def _footer(canvas, doc):
            canvas.saveState()
            canvas.setFont("Helvetica", 8)
            canvas.drawString(inch, 0.75 * inch, f"Page {doc.page}")
            canvas.restoreState()

        self.doc.build(
            self.elements,
            onFirstPage=_footer,
            onLaterPages=_footer
        )
