#!/usr/bin/env python3
"""
Master builder and automated quality verifier for the TDTU SOA Project Report.
Generates: docs/report/522H0032_522H0002_522H0017_SOA_Report.docx
"""

import re
import sys
import zipfile
from pathlib import Path
import docx

REPORT_DIR = Path(__file__).resolve().parent
DIAGRAMS_DIR = REPORT_DIR.parent / "diagrams"
SCREENSHOTS_DIR = REPORT_DIR / "screenshots"
TEMPLATE_DOCX = Path("/Users/hung123/Downloads/final/523h0073_523h0037.docx")
OUTPUT_DOCX = REPORT_DIR / "522H0032_522H0002_522H0017_SOA_Report.docx"

sys.path.insert(0, str(REPORT_DIR))

from doc_helpers import init_tdtu_document
from content_front_and_ch1 import build_front_matter, build_chapter_1
from content_ch2_ch3 import build_chapter_2, build_chapter_3
from content_ch4_ch5 import build_chapter_4, build_chapter_5
from content_ch6_ch7_refs import build_chapter_6, build_chapter_7_and_refs

AUTHORS = [
    ("LE TRUNG HUNG", "522H0032"),
    ("[FULL NAME]", "522H0002"),
    ("[FULL NAME]", "522H0017"),
]
TITLE_LINE_1 = "NIKE DIGITAL COMMERCE PLATFORM"
TITLE_LINE_2 = "MICROSERVICES & AGENTIC SHOPPING CONCIERGE"
ADVISOR = "M.A. Duong Huu Phuc"
CITY_YEAR = "HO CHI MINH CITY, 2026"


BANNED_PATTERNS = [
    # 1. Contrastive negations
    (r"\bnot only\b", "contrastive negation: not only"),
    (r"\bbut also\b", "contrastive negation: but also"),
    (r"\bnot just\b", "contrastive negation: not just"),
    (r"\bnot merely\b", "contrastive negation: not merely"),
    (r"\bnot simply\b", "contrastive negation: not simply"),
    (r"\bmore than just\b", "contrastive negation: more than just"),
    (r"\bgoes beyond\b", "contrastive negation: goes beyond"),
    (r"\binstead\b", "contrastive transition: instead"),
    (r"\brather than\b", "contrastive negation: rather than"),
    (r"\bunlike\b", "contrastive negation: unlike"),
    (r"\bfar from\b", "contrastive negation: far from"),
    (r"\bdoes not merely\b", "contrastive negation: does not merely"),
    # 2. Version / refactor / legacy meta-labels
    (r"\bv1\b", "version meta-label: v1"),
    (r"\bv2\b", "version meta-label: v2"),
    (r"\bv3\b", "version meta-label: v3"),
    (r"\bversion\s+[0-9]+\b", "version meta-label: version N"),
    (r"\bphase\s+[0-9]+\b", "project phase meta-label"),
    (r"\brefactor\w*\b", "refactor meta-talk"),
    (r"\bmonolith\w*\b", "monolith migration cliché"),
    (r"\blegacy\b", "legacy process meta-talk"),
    (r"\bseeded\b", "dev seed process meta-talk"),
    (r"\bfinal report\b", "final meta-label"),
    (r"\bfinal version\b", "final version meta-label"),
    # 3. Development-process / internal file & script leaks + mismatched identifiers
    (r"AdidasClone", "repo working folder name leak"),
    (r"adidas-overview", "internal dashboard filename leak"),
    (r"\b[\w.-]+\.(ts|mjs|cjs|sql)\b", "internal source/script filename leak"),
    (r"\blibs/", "internal monorepo path leak"),
    (r"\bapps/", "internal monorepo path leak"),
    (r"\bAPP_NAME\b", "Docker build arg leak"),
    (r"--appendonly", "CLI flag leak"),
    (r"no-new-privileges", "Docker YAML option leak"),
    (r"\bROLE_USER\b", "wrong role name ROLE_USER"),
    (r"\bROLE_ADMIN\b", "wrong role name ROLE_ADMIN"),
    (r"\bgrand_total_minor\b", "wrong column name grand_total_minor"),
    (r"\bFAILED_RETRYABLE\b", "non-existent status FAILED_RETRYABLE"),
    (r"\bREFUND_PENDING\b", "non-existent status REFUND_PENDING"),
    (r":1025\b", "local dev Mailpit port leak"),
    (r"\[\]", "raw empty array brackets in prose"),
    (r"\*_", "wildcard glob prefix in prose"),
    # 4. Raw unparsed Markdown symbols
    (r"`", "raw unparsed backtick leak"),
    (r"\*", "raw unparsed asterisk leak"),
    # 5. AI-writing clichés & wordy fillers
    (r"\bdelve\w*\b", "AI cliché: delve"),
    (r"\btapestry\b", "AI cliché: tapestry"),
    (r"\btestament\b", "AI cliché: testament"),
    (r"\bpivotal\b", "AI cliché: pivotal"),
    (r"\bcrucial\w*\b", "AI cliché: crucial"),
    (r"\bseamless\w*\b", "AI cliché: seamless"),
    (r"\bcutting-edge\b", "AI cliché: cutting-edge"),
    (r"\bstate-of-the-art\b", "AI cliché: state-of-the-art"),
    (r"\bleverag\w*\b", "AI cliché: leverage"),
    (r"\bunderscore\w*\b", "AI cliché: underscore"),
    (r"\bharness\w*\b", "AI cliché: harness"),
    (r"\bmeticulous\w*\b", "AI cliché: meticulous"),
    (r"\bholistic\w*\b", "AI cliché: holistic"),
    (r"\bsynerg\w*\b", "AI cliché: synergy"),
    (r"\bparadigm\w*\b", "AI cliché: paradigm"),
    (r"\bempower\w*\b", "AI cliché: empower"),
    (r"\brealm\b", "AI cliché: realm"),
    (r"\bbeacon\b", "AI cliché: beacon"),
    (r"\brobust\w*\b", "AI cliché: robust"),
    (r"\bcomprehensive\w*\b", "AI cliché: comprehensive"),
    (r"\butiliz\w*\b", "AI cliché: utilize"),
    (r"\bauthoritative\b", "overused AI adjective: authoritative"),
    (r"\bdeterministic\w*\b", "overused AI adjective: deterministic"),
    (r"\bgrounded\b", "overused AI adjective: grounded"),
    (r"\bplays a (key|vital|central) role\b", "AI cliché: plays a key/vital role"),
    (r"\bcornerstone\b", "AI cliché: cornerstone"),
    (r"\bit is worth noting\b", "wordy filler: it is worth noting"),
    (r"\bit should be noted\b", "wordy filler: it should be noted"),
    (r"\bin order to\b", "wordy filler: in order to"),
    (r"—", "AI punctuation: em-dash"),
]


def audit_generated_docx(docx_path: Path):
    d = docx.Document(str(docx_path))
    violations = []

    def scan_text(location: str, raw_text: str):
        cleaned = re.sub(r"/api/v1\b", "/api/uri_one", raw_text)
        cleaned = re.sub(r"v2\.54\.1", "ver_prom", cleaned)
        cleaned = re.sub(r"0\.\.\*", "zero_to_many", cleaned)
        cleaned = re.sub(r"/\*", "/glob_end", cleaned)
        cleaned = re.sub(r"\bTEXT\[\]", "TEXT_ARRAY_SQL", cleaned)
        for pat, reason in BANNED_PATTERNS:
            m = re.search(pat, cleaned, flags=re.IGNORECASE)
            if m:
                snippet = raw_text[max(0, m.start() - 30): min(len(raw_text), m.end() + 30)]
                violations.append((location, reason, snippet))

    for idx, p in enumerate(d.paragraphs[28:], start=28):
        if p.text.strip():
            scan_text(f"Paragraph[{idx}]", p.text)

    for t_idx, tbl in enumerate(d.tables):
        for r_idx, row in enumerate(tbl.rows):
            for c_idx, cell in enumerate(row.cells):
                txt = cell.text.strip()
                if txt:
                    scan_text(f"Table[{t_idx}]R{r_idx}C{c_idx}", txt)

    # Verify bookmarks, hyperlinks, and zero auto-numbering (<w:numPr>) on Heading styles
    z = zipfile.ZipFile(str(docx_path))
    xml_str = z.read("word/document.xml").decode("utf-8")
    styles_xml = z.read("word/styles.xml").decode("utf-8")
    bms = set(re.findall(r'w:bookmarkStart [^>]*w:name="([^"]+)"', xml_str))
    anchors = re.findall(r'w:hyperlink w:anchor="([^"]+)"', xml_str)
    missing_anchors = sorted(set(anchors) - bms)

    import xml.etree.ElementTree as ET
    W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    styles_root = ET.fromstring(styles_xml)
    heading_numpr_bugs = []
    for st in styles_root.findall(f"{W}style"):
        nm_el = st.find(f"{W}name")
        nm = nm_el.attrib.get(f"{W}val", "") if nm_el is not None else ""
        if nm.lower().startswith("heading ") and st.find(f".//{W}numPr") is not None:
            heading_numpr_bugs.append(f"styles.xml:{nm}")
    if "word/numbering.xml" in z.namelist():
        num_root = ET.fromstring(z.read("word/numbering.xml").decode("utf-8"))
        for ps in num_root.findall(f".//{W}pStyle"):
            heading_numpr_bugs.append(f"numbering.xml:pStyle={ps.attrib.get(f'{W}val')}")

    word_count = sum(len(p.text.split()) for p in d.paragraphs) + sum(
        len(cell.text.split()) for tbl in d.tables for row in tbl.rows for cell in row.cells
    )
    return {
        "paragraphs": len(d.paragraphs),
        "tables": len(d.tables),
        "sections": len(d.sections),
        "inline_shapes": len(d.inline_shapes),
        "words": word_count,
        "bookmarks": len(bms),
        "hyperlinks": len(anchors),
        "missing_anchors": missing_anchors,
        "has_pg_borders": "pgBorders" in xml_str,
        "heading_numpr_bugs": heading_numpr_bugs,
        "violations": violations,
    }


def main():
    assert TEMPLATE_DOCX.exists(), f"Missing TDTU template: {TEMPLATE_DOCX}"
    for i in range(1, 10):
        matches = list(DIAGRAMS_DIR.glob(f"fig{i}_*.png"))
        assert matches, f"Missing diagram fig{i} in {DIAGRAMS_DIR}"

    doc = init_tdtu_document(
        str(TEMPLATE_DOCX),
        authors=AUTHORS,
        title_line1=TITLE_LINE_1,
        title_line2=TITLE_LINE_2,
        advisor=ADVISOR,
        city_year=CITY_YEAR,
    )

    build_front_matter(doc, AUTHORS, ADVISOR)
    build_chapter_1(doc, str(DIAGRAMS_DIR))
    build_chapter_2(doc, str(DIAGRAMS_DIR))
    build_chapter_3(doc, str(DIAGRAMS_DIR))
    build_chapter_4(doc, str(DIAGRAMS_DIR))
    build_chapter_5(doc, str(DIAGRAMS_DIR))
    build_chapter_6(doc, str(DIAGRAMS_DIR), str(SCREENSHOTS_DIR))
    build_chapter_7_and_refs(doc)

    OUTPUT_DOCX.parent.mkdir(parents=True, exist_ok=True)
    doc.save(str(OUTPUT_DOCX))
    print(f"Saved DOCX: {OUTPUT_DOCX} ({OUTPUT_DOCX.stat().st_size / (1024*1024):.2f} MB)")

    stats = audit_generated_docx(OUTPUT_DOCX)
    print(
        f"Stats -> Paragraphs: {stats['paragraphs']}, Tables: {stats['tables']}, "
        f"Sections: {stats['sections']}, Figures: {stats['inline_shapes']}, "
        f"Words: {stats['words']}, Links: {stats['hyperlinks']}/{stats['bookmarks']}, "
        f"CoverBorder: {stats['has_pg_borders']}"
    )
    if stats["missing_anchors"]:
        print("BROKEN TOC/LOF HYPERLINKS:", stats["missing_anchors"])
        sys.exit(3)
    if stats["heading_numpr_bugs"]:
        print("DOUBLE-NUMBERING BUG IN HEADING STYLES:", stats["heading_numpr_bugs"])
        sys.exit(4)
    if stats["violations"]:
        print(f"AUDIT VIOLATIONS FOUND ({len(stats['violations'])}):")
        for loc, reason, snip in stats["violations"]:
            print(f"  - {loc}: {reason} -> {snip!r}")
        sys.exit(2)
    print("ALL AUDITS PASSED: 0 markup leaks, 0 process jargon leaks, 0 banned negations, 0 AI clichés!")


if __name__ == "__main__":
    main()
