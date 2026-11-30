#!/usr/bin/env python3
"""
Generate a streamlined, focused Word document (.docx) containing ONLY
the Problem Statement (including the problems solved) and the 10 Foundational Assumptions.
"""

import sys
import docx
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn

def set_cell_background(cell, fill_hex):
    """Set background color of a table cell."""
    tcPr = cell._tc.get_or_add_tcPr()
    shd = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{fill_hex}"/>')
    tcPr.append(shd)

def set_cell_margins(cell, top=140, bottom=140, left=180, right=180):
    """Set inner padding for a table cell (values in dxa: 20 dxa = 1 pt)."""
    tcPr = cell._tc.get_or_add_tcPr()
    tcMar = OxmlElement('w:tcMar')
    for m, val in [('top', top), ('bottom', bottom), ('left', left), ('right', right)]:
        node = OxmlElement(f'w:{m}')
        node.set(qn('w:w'), str(val))
        node.set(qn('w:type'), 'dxa')
        tcMar.append(node)
    tcPr.append(tcMar)

def set_cell_border(cell, **kwargs):
    """Set cell borders."""
    tcPr = cell._tc.get_or_add_tcPr()
    tcBorders = OxmlElement('w:tcBorders')
    for edge in ('top', 'left', 'bottom', 'right', 'insideH', 'insideV'):
        edge_data = kwargs.get(edge)
        if edge_data:
            tag = f'w:{edge}'
            element = OxmlElement(tag)
            element.set(qn('w:val'), edge_data.get('val', 'single'))
            element.set(qn('w:sz'), str(edge_data.get('sz', 4)))
            element.set(qn('w:space'), '0')
            element.set(qn('w:color'), edge_data.get('color', 'auto'))
            tcBorders.append(element)
    tcPr.append(tcBorders)

def create_document():
    doc = Document()

    # Page Margins: 1 inch all around
    for s in doc.sections:
        s.top_margin = Inches(1.0)
        s.bottom_margin = Inches(1.0)
        s.left_margin = Inches(1.0)
        s.right_margin = Inches(1.0)
        s.header_distance = Inches(0.5)
        s.footer_distance = Inches(0.5)

        # Subtle Header
        header = s.header
        hp = header.paragraphs[0]
        hp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        hrun = hp.add_run("AyuTrace — Problem Statement & Assumptions")
        hrun.font.name = "Calibri"
        hrun.font.size = Pt(8.5)
        hrun.font.color.rgb = RGBColor(120, 113, 108)

        # Subtle Footer
        footer = s.footer
        fp = footer.paragraphs[0]
        fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
        frun = fp.add_run("AyuTrace Clinical Systems")
        frun.font.name = "Calibri"
        frun.font.size = Pt(8.5)
        frun.font.color.rgb = RGBColor(140, 130, 122)

    # Palette
    COLOR_PRIMARY = RGBColor(0, 89, 76)       # #00594C - Forest Teal
    COLOR_SECONDARY = RGBColor(15, 118, 110)  # #0F766E - Mint Teal
    COLOR_TEXT = RGBColor(28, 25, 23)         # #1C1917 - Text dark
    COLOR_MUTED = RGBColor(87, 83, 78)        # #57534E - Stone gray
    HEX_PRIMARY = "00594C"

    # ==========================
    # Title
    # ==========================
    p_title = doc.add_paragraph()
    p_title.paragraph_format.space_before = Pt(0)
    p_title.paragraph_format.space_after = Pt(4)
    run_title = p_title.add_run("AyuTrace: Problem Statement & Assumptions")
    run_title.font.name = "Calibri"
    run_title.font.size = Pt(22)
    run_title.font.bold = True
    run_title.font.color.rgb = COLOR_PRIMARY

    p_sub = doc.add_paragraph()
    p_sub.paragraph_format.space_before = Pt(0)
    p_sub.paragraph_format.space_after = Pt(16)
    run_sub = p_sub.add_run("Core operational challenge, defined scope of resolution, and 10 foundational system assumptions.")
    run_sub.font.name = "Calibri"
    run_sub.font.size = Pt(11)
    run_sub.font.color.rgb = COLOR_MUTED

    # Helpers
    def add_h1(text):
        h = doc.add_paragraph()
        h.paragraph_format.space_before = Pt(16)
        h.paragraph_format.space_after = Pt(6)
        h.paragraph_format.keep_with_next = True
        r = h.add_run(text)
        r.font.name = "Calibri"
        r.font.size = Pt(14)
        r.font.bold = True
        r.font.color.rgb = COLOR_PRIMARY
        return h

    def add_body(text, bold_prefix=None, space_after=6):
        p = doc.add_paragraph()
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(space_after)
        p.paragraph_format.line_spacing = 1.15
        if bold_prefix:
            br = p.add_run(bold_prefix)
            br.font.name = "Calibri"
            br.font.size = Pt(10.5)
            br.font.bold = True
            br.font.color.rgb = COLOR_TEXT
        r = p.add_run(text)
        r.font.name = "Calibri"
        r.font.size = Pt(10.5)
        r.font.color.rgb = COLOR_TEXT
        return p

    # ==========================
    # 1. Problem Statement
    # ==========================
    add_h1("1. Problem Statement")

    # Shaded Callout Box for Core Statement
    ps_table = doc.add_table(rows=1, cols=1)
    ps_table.alignment = WD_TABLE_ALIGNMENT.CENTER
    ps_cell = ps_table.rows[0].cells[0]
    ps_cell.width = Inches(6.5)
    set_cell_background(ps_cell, "F4F9F8")
    set_cell_margins(ps_cell, top=140, bottom=140, left=180, right=180)
    set_cell_border(ps_cell,
                    left=dict(sz=24, val='single', color=HEX_PRIMARY),
                    top=dict(sz=4, val='single', color="D1E2DF"),
                    bottom=dict(sz=4, val='single', color="D1E2DF"),
                    right=dict(sz=4, val='single', color="D1E2DF"))

    ps_p = ps_cell.paragraphs[0]
    ps_p.paragraph_format.space_before = Pt(0)
    ps_p.paragraph_format.space_after = Pt(0)
    r_statement = ps_p.add_run(
        "\"Traditional pharmacy management and hospital point-of-sale (POS) systems track pharmaceuticals "
        "primarily as fungible unit quantities rather than immutable, batch-specific clinical lots. "
        "This creates a critical lack of lot-level traceability, leads to manual transcription errors during stock intake, "
        "results in catastrophic patient risk through the inadvertent dispensing of expired or recalled medicines, "
        "and causes millions in financial dead-stock write-offs due to sub-optimal First Expired, First Out (FEFO) inventory rotation.\""
    )
    r_statement.font.name = "Calibri"
    r_statement.font.size = Pt(11)
    r_statement.font.bold = True
    r_statement.font.italic = True
    r_statement.font.color.rgb = COLOR_PRIMARY

    p_spacer = doc.add_paragraph()
    p_spacer.paragraph_format.space_before = Pt(8)
    p_spacer.paragraph_format.space_after = Pt(0)

    add_body("Specifically, the system resolves the following core problems:")
    add_body(" Traditional systems record aggregate item quantities (e.g., '100 bottles'), masking whether individual units belong to active, expiring, or recalled batches. AyuTrace binds every unit balance directly to its unique manufacturer lot.", bold_prefix="• Lack of Lot-Level Traceability: ")
    add_body(" Pharmacists and technicians manually type tiny alphanumeric batch strings and dates under high-volume pressure, resulting in an 8–14% entry error rate. AyuTrace automates extraction using multimodal packaging vision OCR.", bold_prefix="• Manual Intake Transcription Friction: ")
    add_body(" Pharmaceutical packaging commonly declares expiry as month/year (e.g., 'EXP 08/2026'). Conventional tools either truncate to the 1st of the month (prematurely destroying usable stock) or fail to parse strings. AyuTrace mathematically normalizes dates to the statutory last calendar second of that month (August 31, 2026, 23:59:59).", bold_prefix="• Inaccurate Expiry Date Normalization: ")
    add_body(" Generic ERP platforms default to First In, First Out (FIFO) based on delivery date rather than product expiry. AyuTrace enforces a deterministic First Expired, First Out (FEFO) priority queue, ensuring stock with the shortest remaining shelf life is dispensed first.", bold_prefix="• Inverted Inventory Rotation (FIFO vs. FEFO): ")
    add_body(" Stock movements between central stores, outpatient pharmacies, and crash carts frequently lack auditable custody logs. AyuTrace enforces atomic inter-facility transfers with verified actor and location logging.", bold_prefix="• Ward Transfer & Custody Blind Spots: ")
    add_body(" Expired medicines present acute chemical toxicity and treatment failure risks. AyuTrace implements automatic quarantine locks that prevent expired or unverified batches from being selected for patient dispensation.", bold_prefix="• Accidental Dispensing of Expired Drugs: ")

    # ==========================
    # 2. The 10 Assumptions
    # ==========================
    add_h1("2. The 10 Foundational Assumptions")
    add_body("The problem statement and its operational resolution are defined by the following ten foundational assumptions:")

    assumptions = [
        (
            "1. Packaging Labelling Standard Assumption",
            "Medicine packaging (blister packs, cartons, vials, ampoules, strips) carries human-readable manufacturer lot/batch numbers and expiry declarations printed in ink, thermal embossing, or laser etching, conforming to national or international pharmaceutical packaging mandates. The system assumes physical packaging contains optically legible text characters."
        ),
        (
            "2. Statutory Expiry Interpretation Assumption (The 'Last-Day' Rule)",
            "In accordance with statutory pharmaceutical regulations and pharmacopeial standards, when a manufacturer prints an expiration date specifying only month and year (e.g., 'EXP 08/2026'), the product is chemically and legally guaranteed to maintain full therapeutic potency through the final calendar day of that month (August 31, 2026, 23:59:59). The system assumes evaluating dates to the first of the month is chemically inaccurate and causes premature waste."
        ),
        (
            "3. Human-in-the-Loop Clinical Verification Assumption",
            "Computer vision and machine learning models, while highly accurate, cannot be granted autonomous authority over patient-facing medical records. The system assumes that no automated OCR output can be written to live inventory balances without explicit review and verification by an authorized healthcare worker (pharmacist, nurse, or pharmacy technician)."
        ),
        (
            "4. Inventory Rotation Priority Assumption (FEFO over FIFO)",
            "Healthcare inventory depreciation is governed by physical stability rather than acquisition age. The system assumes that inventory rotation must prioritize First Expired, First Out (FEFO) rather than First In, First Out (FIFO) to systematically prevent older manufacturing lots from remaining untouched behind newer shipments."
        ),
        (
            "5. Decentralized Multi-Location Facility Assumption",
            "A healthcare organization does not maintain inventory in a single monolithic storeroom; it operates across segmented physical locations (Central Store, Outpatient Pharmacy, Emergency Crash Carts, Refrigerated Vaults). The system assumes stock must be tracked both in aggregate and at distinct physical coordinates."
        ),
        (
            "6. Commodity Hardware & Optical Capture Accessibility Assumption",
            "Clinical workstations and pharmacy dispensing counters are equipped with standard computing devices (laptops, desktops, tablets, smartphones) with commodity 1080p cameras operating under standard indoor clinical lighting (300–500 lux). The system assumes specialized industrial laser scanners are not mandatory."
        ),
        (
            "7. Regulatory Non-Repudiation Assumption",
            "Every operational event affecting drug inventory (intake, transfer, dispense, adjustment, or quarantine) must be attributable to an identified user, authenticated session, reason code, and immutable timestamp. The system assumes that anonymous or untracked stock adjustments are strictly prohibited."
        ),
        (
            "8. Statutory Zero-Dispense Quarantine Assumption",
            "Once a medicine batch crosses its statutory expiration date (or is flagged for recall), it represents an immediate clinical toxicity and treatment failure risk. The system assumes a zero-tolerance policy: expired stock must be immediately blocked from selection in dispensing workflows."
        ),
        (
            "9. Network Resilience & Offline-First Failover Assumption",
            "Healthcare facilities periodically experience network latency, serverless cold starts, and database connection pooler timeouts. The system assumes that client-side dashboards and scanner interfaces must incorporate defensive null-coalescing and cached failover data so clinical duties are never blocked by network disruptions."
        ),
        (
            "10. Dual-Abstraction Data Model Assumption",
            "Healthcare stakeholders require dual representations of inventory: prescribers and procurement officers require high-level formulation totals (e.g., total 650mg Paracetamol units), while dispensing staff and drug inspectors require strict lot-level segregation (e.g., Lot #AUG-2026-X on Shelf B-3). The system assumes the data model must decouple Medicine Master definitions from Batch Lots and Location Balances."
        )
    ]

    for title, desc in assumptions:
        p_a = doc.add_paragraph()
        p_a.paragraph_format.space_before = Pt(8)
        p_a.paragraph_format.space_after = Pt(2)
        p_a.paragraph_format.keep_with_next = True
        r_at = p_a.add_run(title)
        r_at.font.name = "Calibri"
        r_at.font.size = Pt(11)
        r_at.font.bold = True
        r_at.font.color.rgb = COLOR_PRIMARY

        add_body(desc, space_after=6)

    return doc

if __name__ == "__main__":
    output_path = "/Users/chanakyasmacairm5/Documents/GitHub/AyuTrace/AyuTrace_Problem_Statement_and_Assumptions.docx"
    doc = create_document()
    doc.save(output_path)
    print(f"Focused document successfully created at: {output_path}")
