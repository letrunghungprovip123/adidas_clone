#!/usr/bin/env python3
"""
OpenXML / python-docx helper library for Ton Duc Thang University (TDTU)
Faculty of Information Technology — Service Oriented Architecture Report.
Clones official TDTU cover frame, crest logo, headers, and styles from template.
"""

import copy
import re
from pathlib import Path
import docx
from docx.shared import Cm, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_ALIGN_VERTICAL
from docx.enum.section import WD_SECTION, WD_ORIENT
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import qn, nsdecls
from PIL import Image

W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"



_BM_COUNTER = [100]


def add_bookmark(p, name: str):
    _BM_COUNTER[0] += 1
    bid = str(_BM_COUNTER[0])
    start = OxmlElement("w:bookmarkStart")
    start.set(qn("w:id"), bid)
    start.set(qn("w:name"), name)
    end = OxmlElement("w:bookmarkEnd")
    end.set(qn("w:id"), bid)
    pPr = p._p.pPr
    if pPr is not None:
        pPr.addnext(start)
    else:
        p._p.insert(0, start)
    p._p.append(end)


def anchor_for_label(label: str):
    m = re.match(r"CHAPTER (\d+)\.", label)
    if m:
        return f"ch{m.group(1)}"
    m = re.match(r"(\d+)\.(\d+)\s", label)
    if m:
        return f"sec_{m.group(1)}_{m.group(2)}"
    m = re.match(r"Figure (\d+)\.", label)
    if m:
        return f"fig{m.group(1)}"
    m = re.match(r"Table (\d+)\.(\d+)\.", label)
    if m:
        return f"tbl_{m.group(1)}_{m.group(2)}"
    if label.strip() == "REFERENCES":
        return "refs"
    return None


def _fld(p_el_parent, kind):
    r = OxmlElement("w:r")
    fc = OxmlElement("w:fldChar")
    fc.set(qn("w:fldCharType"), kind)
    r.append(fc)
    p_el_parent.append(r)


def _linked_entry(doc, style_name, label, page_hint, anchor, size, bold, left_cm=0.0, before=2, after=3):
    p = doc.add_paragraph(style=style_name)
    pf = p.paragraph_format
    pf.left_indent = Cm(left_cm)
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing = 1.25
    pf.alignment = WD_ALIGN_PARAGRAPH.LEFT
    pPr = p._p.get_or_add_pPr()
    old = pPr.find(qn("w:tabs"))
    if old is not None:
        pPr.remove(old)
    pPr.append(parse_xml(f'<w:tabs {nsdecls("w")}><w:tab w:val="right" w:leader="dot" w:pos="8780"/></w:tabs>'))

    def mk(text):
        r = p.add_run(text)
        set_run_font(r, "Times New Roman", size, bold=bold)
        p._p.remove(r._r)
        return r._r

    if anchor:
        h = OxmlElement("w:hyperlink")
        h.set(qn("w:anchor"), anchor)
        h.set(qn("w:history"), "1")
        h.append(mk(label))
        h.append(mk("\t"))
        _fld(h, "begin")
        ri = OxmlElement("w:r")
        it = OxmlElement("w:instrText")
        it.set(qn("xml:space"), "preserve")
        it.text = f" PAGEREF {anchor} \\h "
        ri.append(it)
        h.append(ri)
        _fld(h, "separate")
        h.append(mk(page_hint))
        _fld(h, "end")
        p._p.append(h)
    else:
        p._p.append(mk(label))
        p._p.append(mk("\t"))
        p._p.append(mk(page_hint))
    return p


def set_run_font(run, font_name="Times New Roman", size_pt=13.0, bold=False, italic=False, color_rgb=None):
    run.font.name = font_name
    run.font.size = Pt(size_pt)
    run.bold = bold
    run.italic = italic
    if color_rgb is not None:
        run.font.color.rgb = RGBColor(*color_rgb)
    rPr = run._r.get_or_add_rPr()
    rFonts = rPr.find(qn("w:rFonts"))
    if rFonts is None:
        rFonts = OxmlElement("w:rFonts")
        rPr.insert(0, rFonts)
    rFonts.set(qn("w:ascii"), font_name)
    rFonts.set(qn("w:hAnsi"), font_name)
    rFonts.set(qn("w:cs"), font_name)
    rFonts.set(qn("w:eastAsia"), font_name)


def append_rich_runs(p, text, base_size=13.0, base_bold=False, base_italic=False, base_color=None):
    """
    Parses lightweight inline markup without leaking raw symbols:
      **bold** -> Times New Roman bold
      *italic* -> Times New Roman italic
      `code`   -> Consolas (size - 1.5 pt) dark slate
    """
    token_re = re.compile(r"(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)")
    parts = token_re.split(text)
    for part in parts:
        if not part:
            continue
        if part.startswith("**") and part.endswith("**"):
            inner = part[2:-2]
            if "`" in inner:
                append_rich_runs(p, inner, base_size=base_size, base_bold=True, base_italic=base_italic, base_color=base_color)
            else:
                r = p.add_run(inner)
                set_run_font(r, "Times New Roman", base_size, bold=True, italic=base_italic, color_rgb=base_color)
        elif part.startswith("`") and part.endswith("`"):
            r = p.add_run(part[1:-1])
            set_run_font(r, "Consolas", max(9.5, base_size - 1.5), bold=base_bold, italic=False, color_rgb=(30, 41, 59))
        elif part.startswith("*") and part.endswith("*") and len(part) > 2:
            r = p.add_run(part[1:-1])
            set_run_font(r, "Times New Roman", base_size, bold=base_bold, italic=True, color_rgb=base_color)
        else:
            r = p.add_run(part)
            set_run_font(r, "Times New Roman", base_size, bold=base_bold, italic=base_italic, color_rgb=base_color)


def replace_paragraph_single_run(p, text, size_pt=14.0, bold=True, align=WD_ALIGN_PARAGRAPH.CENTER):
    for r in list(p.runs):
        p._p.remove(r._r)
    if align is not None:
        p.alignment = align
    r = p.add_run(text)
    set_run_font(r, "Times New Roman", size_pt=size_pt, bold=bold)


def _add_cover_page_content(doc, logo_path: str, authors: list[tuple[str, str]], title_line1: str, title_line2: str, advisor: str | None, city_year: str, page_break_before=False):
    def add_centered(txt: str, sz: float, bold=True, before=0, after=2, pb=False):
        p = doc.add_paragraph()
        pf = p.paragraph_format
        pf.alignment = WD_ALIGN_PARAGRAPH.CENTER
        pf.space_before = Pt(before)
        pf.space_after = Pt(after)
        pf.line_spacing = 1.2
        pf.page_break_before = pb
        if txt:
            r = p.add_run(txt)
            set_run_font(r, "Times New Roman", size_pt=sz, bold=bold)
        return p

    add_centered("VIETNAM GENERAL CONFEDERATION OF LABOR", 13.5, bold=False, before=6, after=2, pb=page_break_before)
    add_centered("TON DUC THANG UNIVERSITY", 14.0, bold=True, before=0, after=2)
    add_centered("FACULTY OF INFORMATION TECHNOLOGY", 14.0, bold=True, before=0, after=18)

    p_logo = doc.add_paragraph()
    p_logo.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_logo.paragraph_format.space_before = Pt(4)
    p_logo.paragraph_format.space_after = Pt(22)
    r_logo = p_logo.add_run()
    r_logo.add_picture(logo_path, width=Cm(4.5))

    for idx, (full_name, sid) in enumerate(authors):
        after_pt = 26 if idx == len(authors) - 1 else 3
        add_centered(f"{full_name} – {sid}", 13.5, bold=True, before=0, after=after_pt)

    add_centered("SERVICE ORIENTED ARCHITECTURE", 20.0, bold=True, before=12, after=4)
    add_centered("FINAL PROJECT", 18.0, bold=True, before=0, after=28)

    add_centered(title_line1, 18.5, bold=True, before=8, after=6)
    add_centered(title_line2, 14.5, bold=True, before=0, after=(32 if advisor else 142))

    if advisor:
        add_centered("Advised by", 13.5, bold=False, before=8, after=3)
        add_centered(advisor, 14.5, bold=True, before=0, after=58)

    return add_centered(city_year, 13.5, bold=True, before=12, after=0)


def init_tdtu_document(template_path: str, authors: list[tuple[str, str]], title_line1: str, title_line2: str, advisor: str, city_year: str):
    """
    Loads the TDTU template to inherit official styles and headers (blank cover header,
    Roman front-matter header, Arabic body header), builds centered Outer & Inner Cover
    pages with official TDTU crest logo and double-line page frame, and prepares clean
    Front Matter + Main Body sections.
    """
    doc = docx.Document(template_path)
    body = doc._body._body

    # Capture sectPr templates before clearing body
    sect_cover = copy.deepcopy(doc.paragraphs[47]._p.pPr.sectPr)       # rId4 -> header1 (blank)
    sect_roman = copy.deepcopy(doc.paragraphs[61]._p.pPr.sectPr)       # rId5 -> header2 (lowerRoman, start=1)
    sect_arabic = copy.deepcopy(body.find(qn("w:sectPr")))             # rId6 -> header3 (Arabic, start=1)

    old_bdr = sect_cover.find(qn("w:pgBorders"))
    if old_bdr is not None:
        sect_cover.remove(old_bdr)

    # Strip inherited automatic list numbering (<w:numPr>) and stray list indents (<w:ind>)
    # from Heading 1..9 in styles.xml so explicit chapter/section numbers never double-number
    # while preserving <w:outlineLvl> for Word Navigation Pane and TOC navigation.
    for style in doc.styles:
        sname = (style.name or "").lower()
        if sname.startswith("heading ") and style.type == 1:
            pPr = style._element.find(qn("w:pPr"))
            if pPr is not None:
                for tag in ("w:numPr", "w:ind"):
                    el = pPr.find(qn(tag))
                    if el is not None:
                        pPr.remove(el)

    # Also remove <w:pStyle> back-links in word/numbering.xml so Word never re-binds
    # multilevel list numbering onto Heading 1..9 paragraphs.
    try:
        num_el = doc.part.numbering_part.numbering_definitions._numbering
        for lvl in num_el.findall(f".//{qn('w:lvl')}"):
            for ps in list(lvl.findall(qn("w:pStyle"))):
                lvl.remove(ps)
    except Exception:
        pass

    # Clear all paragraphs/tables except trailing <w:sectPr>
    for child in list(body):
        if child.tag == qn("w:sectPr"):
            continue
        body.remove(child)

    cur_body_sect = body.find(qn("w:sectPr"))
    if cur_body_sect is not None:
        body.remove(cur_body_sect)
    body.append(sect_arabic)

    logo_path = str(Path(__file__).resolve().parent / "screenshots" / "tdtu_logo.png")
    # Page 1: Outer Cover (attach sectPr to a dedicated empty break paragraph to avoid \x0c glyph in QuickLook)
    _add_cover_page_content(doc, logo_path, authors, title_line1, title_line2, advisor=None, city_year=city_year, page_break_before=False)
    p_s0 = doc.add_paragraph()
    p_s0.paragraph_format.space_before = Pt(0)
    p_s0.paragraph_format.space_after = Pt(0)
    p_s0._p.get_or_add_pPr().append(copy.deepcopy(sect_cover))

    # Page 2: Inner Cover
    _add_cover_page_content(doc, logo_path, authors, title_line1, title_line2, advisor=advisor, city_year=city_year, page_break_before=False)
    p_s1 = doc.add_paragraph()
    p_s1.paragraph_format.space_before = Pt(0)
    p_s1.paragraph_format.space_after = Pt(0)
    p_s1._p.get_or_add_pPr().append(copy.deepcopy(sect_cover))

    doc._tdtu_cover_para_count = len(doc.paragraphs)
    doc._tdtu_sect_roman = sect_roman
    doc._tdtu_sect_arabic = sect_arabic
    doc._tdtu_body_started = False
    return doc


def close_front_matter_section(doc):
    """
    Ends the Roman-numbered Front Matter section so the next paragraph begins
    on Arabic Page 1 (Chapter 1).
    """
    p = doc.add_paragraph()
    pPr = p._p.get_or_add_pPr()
    pPr.append(copy.deepcopy(doc._tdtu_sect_roman))
    doc._tdtu_body_started = True


def format_paragraph_spacing(p, before_pt=0, after_pt=6, line_mult=1.35, align=WD_ALIGN_PARAGRAPH.JUSTIFY, keep_with_next=False):
    pf = p.paragraph_format
    pf.space_before = Pt(before_pt)
    pf.space_after = Pt(after_pt)
    pf.line_spacing = line_mult
    pf.alignment = align
    pf.keep_with_next = keep_with_next


def add_front_heading(doc, title: str, page_break=False):
    if page_break:
        doc.add_page_break()
    p = doc.add_paragraph()
    format_paragraph_spacing(p, before_pt=6, after_pt=14, line_mult=1.2, align=WD_ALIGN_PARAGRAPH.CENTER, keep_with_next=True)
    r = p.add_run(title.upper())
    set_run_font(r, "Times New Roman", 16.0, bold=True)
    if title.upper() == "REFERENCES":
        add_bookmark(p, "refs")
    return p


def add_chapter_heading(doc, ch_num: int, title: str, first_chapter=False):
    if not first_chapter:
        doc.add_page_break()
    p = doc.add_paragraph(style="Heading 1")
    format_paragraph_spacing(p, before_pt=6, after_pt=14, line_mult=1.25, align=WD_ALIGN_PARAGRAPH.LEFT, keep_with_next=True)
    p.paragraph_format.left_indent = Cm(0)
    p.paragraph_format.first_line_indent = Cm(0)
    for r in list(p.runs):
        p._p.remove(r._r)
    r = p.add_run(f"CHAPTER {ch_num}. {title.upper()}")
    set_run_font(r, "Times New Roman", 16.0, bold=True, color_rgb=(15, 23, 42))
    add_bookmark(p, f"ch{ch_num}")
    return p


def add_h2(doc, sec_code: str, title: str):
    p = doc.add_paragraph(style="Heading 2")
    format_paragraph_spacing(p, before_pt=12, after_pt=6, line_mult=1.25, align=WD_ALIGN_PARAGRAPH.LEFT, keep_with_next=True)
    p.paragraph_format.left_indent = Cm(0)
    p.paragraph_format.first_line_indent = Cm(0)
    for r in list(p.runs):
        p._p.remove(r._r)
    r = p.add_run(f"{sec_code} {title}")
    set_run_font(r, "Times New Roman", 14.0, bold=True, color_rgb=(15, 23, 42))
    add_bookmark(p, "sec_" + sec_code.replace(".", "_"))
    return p


def add_h3(doc, sub_code: str, title: str):
    p = doc.add_paragraph(style="Heading 3")
    format_paragraph_spacing(p, before_pt=9, after_pt=4, line_mult=1.25, align=WD_ALIGN_PARAGRAPH.LEFT, keep_with_next=True)
    p.paragraph_format.left_indent = Cm(0)
    p.paragraph_format.first_line_indent = Cm(0)
    for r in list(p.runs):
        p._p.remove(r._r)
    label = f"{sub_code} {title}".strip()
    r = p.add_run(label)
    set_run_font(r, "Times New Roman", 13.0, bold=True, color_rgb=(30, 41, 59))
    return p


def add_body(doc, text: str, before_pt=0, after_pt=6, align=WD_ALIGN_PARAGRAPH.JUSTIFY):
    p = doc.add_paragraph()
    format_paragraph_spacing(p, before_pt=before_pt, after_pt=after_pt, line_mult=1.35, align=align)
    append_rich_runs(p, text, base_size=13.0)
    return p


def add_bullet(doc, lead_bold: str, text: str, after_pt=4):
    p = doc.add_paragraph()
    pf = p.paragraph_format
    pf.left_indent = Cm(0.75)
    pf.first_line_indent = Cm(-0.45)
    pf.space_before = Pt(0)
    pf.space_after = Pt(after_pt)
    pf.line_spacing = 1.3
    pf.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY

    r_bul = p.add_run("•  ")
    set_run_font(r_bul, "Times New Roman", 13.0, bold=True)
    if lead_bold:
        append_rich_runs(p, f"{lead_bold}: ", base_size=13.0, base_bold=True)
    append_rich_runs(p, text, base_size=13.0)
    return p


def add_numbered_rule(doc, idx: int, title: str, items: list[str]):
    p_head = doc.add_paragraph()
    format_paragraph_spacing(p_head, before_pt=6, after_pt=3, line_mult=1.3, align=WD_ALIGN_PARAGRAPH.LEFT, keep_with_next=True)
    r = p_head.add_run(f"{idx}. {title}:")
    set_run_font(r, "Times New Roman", 13.0, bold=True)
    for item in items:
        add_bullet(doc, "", item, after_pt=3)


def add_fr_block(doc, fr_id: str, title: str, desc: str, ac_list: list[tuple[str, str]], endpoint: str, downstream: str = ""):
    p_title = doc.add_paragraph()
    format_paragraph_spacing(p_title, before_pt=8, after_pt=2, line_mult=1.25, align=WD_ALIGN_PARAGRAPH.LEFT, keep_with_next=True)
    r_id = p_title.add_run(f"{fr_id}: {title}")
    set_run_font(r_id, "Times New Roman", 13.0, bold=True, color_rgb=(15, 23, 42))

    p_desc = doc.add_paragraph()
    format_paragraph_spacing(p_desc, before_pt=0, after_pt=2, line_mult=1.3, align=WD_ALIGN_PARAGRAPH.JUSTIFY, keep_with_next=True)
    r_dl = p_desc.add_run("Description: ")
    set_run_font(r_dl, "Times New Roman", 13.0, bold=True)
    append_rich_runs(p_desc, desc, base_size=13.0)

    p_ac_hdr = doc.add_paragraph()
    format_paragraph_spacing(p_ac_hdr, before_pt=0, after_pt=2, line_mult=1.25, align=WD_ALIGN_PARAGRAPH.LEFT, keep_with_next=True)
    r_ach = p_ac_hdr.add_run("Acceptance Criteria:")
    set_run_font(r_ach, "Times New Roman", 13.0, bold=True)

    for ac_code, ac_text in ac_list:
        add_bullet(doc, ac_code, ac_text, after_pt=2)

    p_ep = doc.add_paragraph()
    format_paragraph_spacing(p_ep, before_pt=1, after_pt=2 if downstream else 6, line_mult=1.25, align=WD_ALIGN_PARAGRAPH.LEFT)
    r_epl = p_ep.add_run("API Endpoint: ")
    set_run_font(r_epl, "Times New Roman", 12.5, bold=True)
    append_rich_runs(p_ep, endpoint, base_size=12.5)

    if downstream:
        p_ds = doc.add_paragraph()
        format_paragraph_spacing(p_ds, before_pt=0, after_pt=6, line_mult=1.25, align=WD_ALIGN_PARAGRAPH.LEFT)
        r_dsl = p_ds.add_run("Downstream Contract: ")
        set_run_font(r_dsl, "Times New Roman", 12.5, bold=True)
        append_rich_runs(p_ds, downstream, base_size=12.5)


def set_cell_shading(cell, hex_color: str):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{hex_color}"/>')
    tcPr.append(shd)


def set_cell_margins(cell, top=90, bottom=90, left=130, right=130):
    tcPr = cell._tc.get_or_add_tcPr()
    tcMar = OxmlElement("w:tcMar")
    for side, val in [("top", top), ("bottom", bottom), ("left", left), ("right", right)]:
        node = OxmlElement(f"w:{side}")
        node.set(qn("w:w"), str(val))
        node.set(qn("w:type"), "dxa")
        tcMar.append(node)
    tcPr.append(tcMar)


def set_table_borders(table, border_color="CBD5E1"):
    tblPr = table._tbl.tblPr
    borders = parse_xml(
        f'<w:tblBorders {nsdecls("w")}>'
        f'<w:top w:val="single" w:sz="8" w:space="0" w:color="1E293B"/>'
        f'<w:bottom w:val="single" w:sz="8" w:space="0" w:color="1E293B"/>'
        f'<w:insideH w:val="single" w:sz="4" w:space="0" w:color="{border_color}"/>'
        f'<w:insideV w:val="single" w:sz="4" w:space="0" w:color="{border_color}"/>'
        f'<w:left w:val="single" w:sz="4" w:space="0" w:color="{border_color}"/>'
        f'<w:right w:val="single" w:sz="4" w:space="0" w:color="{border_color}"/>'
        f'</w:tblBorders>'
    )
    tblPr.append(borders)


def add_spec_table(doc, table_id: str, caption: str, headers: list[str], rows: list[list[str]], col_widths_cm: list[float], font_size=10.5):
    p_cap = doc.add_paragraph()
    format_paragraph_spacing(p_cap, before_pt=10, after_pt=4, line_mult=1.2, align=WD_ALIGN_PARAGRAPH.LEFT, keep_with_next=True)
    r_id = p_cap.add_run(f"{table_id}: ")
    set_run_font(r_id, "Times New Roman", 12.0, bold=True, color_rgb=(15, 23, 42))
    r_cap = p_cap.add_run(caption)
    set_run_font(r_cap, "Times New Roman", 12.0, bold=False, italic=True, color_rgb=(30, 41, 59))
    add_bookmark(p_cap, "tbl_" + table_id.replace("Table ", "").replace(".", "_"))

    table = doc.add_table(rows=1 + len(rows), cols=len(headers))
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    set_table_borders(table)

    # Header row
    hdr_row = table.rows[0]
    trPr = hdr_row._tr.get_or_add_trPr()
    trPr.append(OxmlElement("w:tblHeader"))
    trPr.append(OxmlElement("w:cantSplit"))
    for c_idx, h_text in enumerate(headers):
        cell = hdr_row.cells[c_idx]
        cell.width = Cm(col_widths_cm[c_idx])
        cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
        set_cell_shading(cell, "1E293B")
        set_cell_margins(cell, top=110, bottom=110, left=120, right=120)
        p = cell.paragraphs[0]
        format_paragraph_spacing(p, before_pt=0, after_pt=0, line_mult=1.15, align=WD_ALIGN_PARAGRAPH.LEFT)
        r = p.add_run(h_text)
        set_run_font(r, "Times New Roman", font_size, bold=True, color_rgb=(255, 255, 255))

    # Data rows
    for r_idx, r_data in enumerate(rows):
        row = table.rows[r_idx + 1]
        r_trPr = row._tr.get_or_add_trPr()
        r_trPr.append(OxmlElement("w:cantSplit"))
        bg = "F8FAFC" if r_idx % 2 == 1 else "FFFFFF"
        for c_idx, val in enumerate(r_data):
            cell = row.cells[c_idx]
            cell.width = Cm(col_widths_cm[c_idx])
            cell.vertical_alignment = WD_ALIGN_VERTICAL.TOP
            set_cell_shading(cell, bg)
            set_cell_margins(cell, top=80, bottom=80, left=115, right=115)
            p = cell.paragraphs[0]
            format_paragraph_spacing(p, before_pt=0, after_pt=0, line_mult=1.2, align=WD_ALIGN_PARAGRAPH.LEFT)
            append_rich_runs(p, val, base_size=font_size)

    p_sp = doc.add_paragraph()
    format_paragraph_spacing(p_sp, before_pt=0, after_pt=6, line_mult=1.0)
    return table


def _clear_sect_page_restart(sect):
    sectPr = sect._sectPr
    pgNum = sectPr.find(qn("w:pgNumType"))
    if pgNum is not None and qn("w:start") in pgNum.attrib:
        del pgNum.attrib[qn("w:start")]


def _configure_portrait_section(sect):
    sect.orientation = WD_ORIENT.PORTRAIT
    sect.page_width = Cm(21.0)
    sect.page_height = Cm(29.7)
    sect.top_margin = Cm(3.5)
    sect.bottom_margin = Cm(3.0)
    sect.left_margin = Cm(3.5)
    sect.right_margin = Cm(2.0)
    sect.header_distance = Cm(1.27)
    sect.footer_distance = Cm(1.27)
    sect.header.is_linked_to_previous = True
    _clear_sect_page_restart(sect)


def _configure_landscape_section(sect):
    sect.orientation = WD_ORIENT.LANDSCAPE
    sect.page_width = Cm(29.7)
    sect.page_height = Cm(21.0)
    sect.top_margin = Cm(2.6)
    sect.bottom_margin = Cm(2.0)
    sect.left_margin = Cm(2.8)
    sect.right_margin = Cm(2.2)
    sect.header_distance = Cm(1.1)
    sect.footer_distance = Cm(1.1)
    sect.header.is_linked_to_previous = True
    _clear_sect_page_restart(sect)


def add_figure_plate(doc, fig_num: int, caption: str, img_path: str, landscape=False, max_w_cm=None, max_h_cm=None):
    """
    Embeds a high-resolution diagram or screenshot with automatic aspect-preserving fit
    and academic figure caption underneath. Uses a dedicated A4 Landscape section when
    landscape=True so dense multi-column diagrams remain razor-sharp in print.
    """
    img_file = Path(img_path)
    with Image.open(img_file) as im:
        px_w, px_h = im.size
    aspect = px_w / float(px_h)

    if landscape:
        sect_land = doc.add_section(WD_SECTION.NEW_PAGE)
        # Preserve start=1 on the previous section ONLY if that previous section was the very first body section!
        _configure_landscape_section(sect_land)
        avail_w = max_w_cm or 24.4
        avail_h = max_h_cm or 14.9
    else:
        avail_w = max_w_cm or 15.4
        avail_h = max_h_cm or 18.8

    target_w = avail_w
    target_h = target_w / aspect
    if target_h > avail_h:
        target_h = avail_h
        target_w = target_h * aspect

    p_img = doc.add_paragraph()
    format_paragraph_spacing(p_img, before_pt=6, after_pt=4, line_mult=1.0, align=WD_ALIGN_PARAGRAPH.CENTER, keep_with_next=True)
    run_img = p_img.add_run()
    run_img.add_picture(str(img_file), width=Cm(target_w))

    p_cap = doc.add_paragraph()
    format_paragraph_spacing(p_cap, before_pt=2, after_pt=10, line_mult=1.2, align=WD_ALIGN_PARAGRAPH.CENTER)
    r_lbl = p_cap.add_run(f"Figure {fig_num}. ")
    set_run_font(r_lbl, "Times New Roman", 12.0, bold=True, color_rgb=(15, 23, 42))
    r_txt = p_cap.add_run(caption)
    set_run_font(r_txt, "Times New Roman", 12.0, bold=False, italic=True, color_rgb=(30, 41, 59))
    add_bookmark(p_cap, f"fig{fig_num}")

    if landscape:
        sect_port = doc.add_section(WD_SECTION.NEW_PAGE)
        _configure_portrait_section(sect_port)


def add_toc_field_and_entries(doc, toc_entries):
    for level, label, page_hint in toc_entries:
        _linked_entry(
            doc, "toc 1" if level == 1 else "toc 2", label, page_hint, anchor_for_label(label),
            13.0, level == 1, left_cm=0.0 if level == 1 else 0.7,
            before=5 if level == 1 else 1, after=2,
        )


def add_list_entry(doc, label: str, page_hint: str):
    _linked_entry(doc, "table of figures", label, page_hint, anchor_for_label(label), 12.5, False)
