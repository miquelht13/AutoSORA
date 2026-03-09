"""
services/word_generator.py
──────────────────────────
Genera el documento Word (.docx) del estudio SORA 2.5 a partir de
los datos del formulario y del análisis geoespacial de Enaire.

Estructura del informe (según metodología EASA SORA 2.5):
  0. Portada
  1. Descripción del ConOps (Concept of Operations)
  2. Evaluación del Riesgo en Tierra (GRC)
  3. Evaluación del Riesgo Aéreo (ARC)
  4. Mitigaciones estratégicas (M1, M2)
  5. Mitigaciones tácticas (TPVR, alertas de tráfico)
  6. Determinación del SAIL
  7. Requisitos Operacionales Específicos (OSO)
  8. Espacios Aéreos afectados (datos de Enaire)
  9. Conclusiones y firmas
"""

import io
from datetime import date
from typing import Any

from docx import Document
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement


# ─── Paleta corporativa ───────────────────────────────────────────────────────
NAVY   = RGBColor(0x0D, 0x1B, 0x40)   # Azul marino
BLUE   = RGBColor(0x00, 0x5B, 0xA4)   # Azul ENAIRE
ORANGE = RGBColor(0xE8, 0x6A, 0x1A)   # Naranja acento
GRAY   = RGBColor(0x6B, 0x73, 0x80)   # Gris texto
WHITE  = RGBColor(0xFF, 0xFF, 0xFF)
BLACK  = RGBColor(0x1A, 0x1A, 0x2E)
RED    = RGBColor(0xC0, 0x00, 0x00)   # Para zonas prohibidas

# ─── Tabla SAIL (SORA 2.5 §C.5) ──────────────────────────────────────────────
SAIL_TABLE = {
    ("ARC-a", "GRC 1"): "SAIL I",  ("ARC-a", "GRC 2"): "SAIL I",
    ("ARC-a", "GRC 3"): "SAIL II", ("ARC-a", "GRC 4"): "SAIL III",
    ("ARC-a", "GRC 5"): "SAIL IV", ("ARC-a", "GRC 6"): "SAIL IV",
    ("ARC-a", "GRC 7"): "SAIL V",
    ("ARC-b", "GRC 1"): "SAIL II", ("ARC-b", "GRC 2"): "SAIL II",
    ("ARC-b", "GRC 3"): "SAIL III",("ARC-b", "GRC 4"): "SAIL IV",
    ("ARC-b", "GRC 5"): "SAIL V",  ("ARC-b", "GRC 6"): "SAIL V",
    ("ARC-b", "GRC 7"): "SAIL VI",
    ("ARC-c", "GRC 1"): "SAIL III",("ARC-c", "GRC 2"): "SAIL III",
    ("ARC-c", "GRC 3"): "SAIL IV", ("ARC-c", "GRC 4"): "SAIL V",
    ("ARC-c", "GRC 5"): "SAIL VI", ("ARC-c", "GRC 6"): "SAIL VI",
    ("ARC-c", "GRC 7"): "SAIL VI",
    ("ARC-d", "GRC 1"): "SAIL IV", ("ARC-d", "GRC 2"): "SAIL IV",
    ("ARC-d", "GRC 3"): "SAIL V",  ("ARC-d", "GRC 4"): "SAIL VI",
    ("ARC-d", "GRC 5"): "SAIL VI", ("ARC-d", "GRC 6"): "SAIL VI",
    ("ARC-d", "GRC 7"): "SAIL VI",
}


def _set_cell_color(cell, hex_color: str):
    """Rellena una celda de tabla con color de fondo."""
    tc   = cell._tc
    tcPr = tc.get_or_add_tcPr()
    shd  = OxmlElement("w:shd")
    shd.set(qn("w:val"),   "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"),  hex_color)
    tcPr.append(shd)


def _heading(doc: Document, text: str, level: int = 1):
    p = doc.add_heading(text, level=level)
    run = p.runs[0] if p.runs else p.add_run(text)
    run.font.color.rgb = NAVY if level == 1 else BLUE
    return p


def _paragraph(doc: Document, text: str, bold=False, italic=False, color=None) -> None:
    p = doc.add_paragraph()
    run = p.add_run(text)
    run.bold  = bold
    run.italic= italic
    run.font.size = Pt(10)
    if color:
        run.font.color.rgb = color
    return p


def _key_value(doc: Document, key: str, value: str):
    p = doc.add_paragraph()
    r1 = p.add_run(f"{key}: ")
    r1.bold = True
    r1.font.color.rgb = NAVY
    r2 = p.add_run(str(value))
    r2.font.color.rgb = BLACK


def _add_table(doc: Document, headers: list[str], rows: list[list[str]],
               header_fill: str = "0D1B40") -> None:
    table = doc.add_table(rows=1, cols=len(headers))
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.CENTER

    # Cabecera
    hdr_cells = table.rows[0].cells
    for i, h in enumerate(headers):
        hdr_cells[i].text = h
        run = hdr_cells[i].paragraphs[0].runs[0]
        run.bold = True
        run.font.color.rgb = WHITE
        run.font.size = Pt(9)
        _set_cell_color(hdr_cells[i], header_fill)

    # Filas de datos
    for j, row_data in enumerate(rows):
        row_cells = table.add_row().cells
        fill = "F2F6FB" if j % 2 == 0 else "FFFFFF"
        for i, cell_val in enumerate(row_data):
            row_cells[i].text = str(cell_val)
            row_cells[i].paragraphs[0].runs[0].font.size = Pt(9)
            _set_cell_color(row_cells[i], fill)

    doc.add_paragraph()


def generate_sora_report(payload: dict[str, Any]) -> bytes:
    """
    Genera el documento SORA 2.5 y lo devuelve como bytes.

    payload esperado:
    {
        "sora_data": { ... },          # Datos del formulario SORA
        "analysis_result": { ... },    # Resultado de intersection.py
        "airspaces": [ ... ],          # Features GeoJSON de Enaire
        "operator_info": { ... },      # Datos del operador
    }
    """
    sora    = payload.get("sora_data", {})
    result  = payload.get("analysis_result", {})
    airspaces = payload.get("airspaces", [])
    operator  = payload.get("operator_info", {})

    doc = Document()

    # ── Márgenes ──────────────────────────────────────────────────────────────
    for section in doc.sections:
        section.top_margin    = Cm(2.5)
        section.bottom_margin = Cm(2.5)
        section.left_margin   = Cm(2.5)
        section.right_margin  = Cm(2.5)

    # ── Estilos base ──────────────────────────────────────────────────────────
    style = doc.styles["Normal"]
    style.font.name = "Calibri"
    style.font.size = Pt(10)

    # ─────────────────────────────────────────────────────────────────────────
    # 0. PORTADA
    # ─────────────────────────────────────────────────────────────────────────
    doc.add_paragraph()
    title_p = doc.add_paragraph()
    title_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = title_p.add_run("ESTUDIO DE RIESGO ESPECÍFICO")
    run.bold = True
    run.font.size = Pt(22)
    run.font.color.rgb = NAVY

    sub_p = doc.add_paragraph()
    sub_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run2 = sub_p.add_run("Metodología SORA 2.5 (EASA)")
    run2.font.size = Pt(14)
    run2.font.color.rgb = BLUE

    doc.add_paragraph()
    op_name = sora.get("operation_name", "Operación UAS")
    op_p = doc.add_paragraph()
    op_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run3 = op_p.add_run(op_name)
    run3.bold = True
    run3.font.size = Pt(16)

    doc.add_paragraph()
    _add_table(doc,
        headers=["Campo", "Valor"],
        rows=[
            ["Operador/Empresa",  operator.get("company", "N/D")],
            ["Responsable",       operator.get("contact", "N/D")],
            ["Número Operador",   operator.get("operator_number", "N/D")],
            ["Fecha de emisión",  str(date.today())],
            ["Versión",           "1.0"],
            ["Clasificación",     "USO INTERNO"],
        ],
    )
    doc.add_page_break()

    # ─────────────────────────────────────────────────────────────────────────
    # 1. DESCRIPCIÓN DEL CONOPS
    # ─────────────────────────────────────────────────────────────────────────
    _heading(doc, "1. Concepto de Operaciones (ConOps)")

    _add_table(doc,
        headers=["Parámetro ConOps", "Valor"],
        rows=[
            ["Tipo de operación",         sora.get("operation_type", "N/D")],
            ["Categoría EASA",            sora.get("easa_category", "Specific")],
            ["Nombre de la operación",    sora.get("operation_name", "N/D")],
            ["Descripción",               sora.get("description", "N/D")],
            ["Área de operación",         sora.get("operation_area_description", "N/D")],
            ["Altura máx. AGL (m)",       sora.get("max_altitude_agl", "N/D")],
            ["Volumen operacional (m)",    sora.get("operational_volume", "N/D")],
            ["Buffer contingencia (m)",   sora.get("contingency_buffer", "N/D")],
            ["VLOS / BVLOS",              sora.get("vlos_bvlos", "N/D")],
            ["Nº máx. UAS simultáneos",   sora.get("max_uas_number", "1")],
            ["Periodo operacional",       sora.get("operational_period", "N/D")],
            ["Condición meteorológica",   sora.get("weather_conditions", "VMC")],
        ],
    )

    _heading(doc, "1.1 Características del UAS", level=2)
    _add_table(doc,
        headers=["Parámetro UAS", "Valor"],
        rows=[
            ["Fabricante / Modelo",    sora.get("uas_model", "N/D")],
            ["Masa máx. despegue (kg)", sora.get("mtom", "N/D")],
            ["Dimensión característica (m)", sora.get("characteristic_dimension", "N/D")],
            ["Velocidad crucero (m/s)", sora.get("cruise_speed", "N/D")],
            ["Velocidad máxima (m/s)",  sora.get("max_speed", "N/D")],
            ["Energía cinética (J)",    sora.get("kinetic_energy", "N/D")],
            ["Tipo propulsión",         sora.get("propulsion_type", "N/D")],
            ["Autonomía (min)",         sora.get("endurance", "N/D")],
            ["Enlace C2",               sora.get("c2_link", "N/D")],
            ["GNSS",                    sora.get("gnss", "N/D")],
        ],
    )

    doc.add_page_break()

    # ─────────────────────────────────────────────────────────────────────────
    # 2. RIESGO EN TIERRA – GRC
    # ─────────────────────────────────────────────────────────────────────────
    _heading(doc, "2. Evaluación del Riesgo en Tierra (GRC)")

    _paragraph(doc,
        "El Ground Risk Class (GRC) intrínseco se determina según §C.3 de SORA 2.5 "
        "en función del entorno de operación y las dimensiones del UAS.")

    grc_intrinsic = sora.get("grc_intrinsic", "N/D")
    m1_mitigation = sora.get("m1_mitigation", "N/D")
    m2_mitigation = sora.get("m2_mitigation", "N/D")
    grc_residual   = sora.get("grc_residual",  "N/D")

    _add_table(doc,
        headers=["Parámetro GRC", "Clase / Valor"],
        rows=[
            ["Entorno de operación",           sora.get("environment", "N/D")],
            ["Densidad poblacional",           sora.get("population_density", "N/D")],
            ["GRC intrínseco (Tabla C.3.1)",   grc_intrinsic],
            ["Mitigación M1 (restricción acceso)", m1_mitigation],
            ["Mitigación M2 (aviso/alarma)",   m2_mitigation],
            ["GRC residual final",             grc_residual],
        ],
    )

    if sora.get("m1_details"):
        _paragraph(doc, f"M1 – Detalles: {sora['m1_details']}", italic=True)
    if sora.get("m2_details"):
        _paragraph(doc, f"M2 – Detalles: {sora['m2_details']}", italic=True)

    doc.add_page_break()

    # ─────────────────────────────────────────────────────────────────────────
    # 3. RIESGO AÉREO – ARC
    # ─────────────────────────────────────────────────────────────────────────
    _heading(doc, "3. Evaluación del Riesgo Aéreo (ARC)")

    _paragraph(doc,
        "El Air Risk Class (ARC) inicial se determina según el análisis de espacios "
        "aéreos (§C.4) considerando los datos de ENAIRE. Se aplican a continuación "
        "mitigaciones tácticas para obtener el ARC residual.")

    arc_initial   = result.get("arc_initial",   sora.get("arc_initial",   "ARC-a"))
    arc_residual  = sora.get("arc_residual",  "N/D")
    tmpr          = sora.get("tmpr",          "N/D")

    _add_table(doc,
        headers=["Parámetro ARC", "Valor"],
        rows=[
            ["Espacio aéreo predominante",     sora.get("airspace_type", "N/D")],
            ["ARC inicial (análisis ENAIRE)",  arc_initial],
            ["Mitigación táctica (TMPR)",      tmpr],
            ["Detección y evitación (DAA)",    sora.get("daa_system", "N/D")],
            ["ARC residual final",             arc_residual],
        ],
    )

    # Resumen de espacios intersectados
    risk_sum = result.get("risk_summary", {})
    if risk_sum:
        _heading(doc, "3.1 Espacios Aéreos Detectados por ENAIRE (resumen)", level=2)
        _add_table(doc,
            headers=["Tipo de Espacio", "Nº Intersecciones"],
            rows=[
                ["Zonas Prohibidas (P)",   risk_sum.get("prohibited_zones", 0)],
                ["Zonas Restringidas (R)", risk_sum.get("restricted_zones", 0)],
                ["Zonas Peligrosas (D)",   risk_sum.get("danger_zones", 0)],
                ["Espacio Controlado (CTR/TMA/CTA)", risk_sum.get("controlled_airspace", 0)],
                ["Zonas UAS",              risk_sum.get("uas_zones", 0)],
                ["TOTAL",                  result.get("total_intersecting", 0)],
            ],
        )

    doc.add_page_break()

    # ─────────────────────────────────────────────────────────────────────────
    # 4. DETERMINACIÓN DEL SAIL
    # ─────────────────────────────────────────────────────────────────────────
    _heading(doc, "4. Determinación del SAIL")

    # Lookup en tabla SAIL
    arc_key = arc_residual if arc_residual != "N/D" else arc_initial
    arc_key = arc_key.split()[0] if arc_key != "N/D" else "ARC-a"
    grc_key = f"GRC {grc_residual}" if grc_residual not in ("N/D", "") else "GRC 1"

    sail_value = SAIL_TABLE.get((arc_key, grc_key), sora.get("sail", "Ver tabla SORA 2.5"))

    _paragraph(doc,
        f"Según la tabla de determinación SAIL (§C.5 SORA 2.5), con {grc_key} "
        f"y {arc_key}, el nivel SAIL resultante es:", bold=False)

    sail_p = doc.add_paragraph()
    sail_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    sail_run = sail_p.add_run(sail_value)
    sail_run.bold = True
    sail_run.font.size = Pt(28)
    sail_run.font.color.rgb = ORANGE

    doc.add_paragraph()

    # ─────────────────────────────────────────────────────────────────────────
    # 5. REQUISITOS OPERACIONALES ESPECÍFICOS (OSO)
    # ─────────────────────────────────────────────────────────────────────────
    doc.add_page_break()
    _heading(doc, "5. Requisitos Operacionales Específicos (OSO)")

    _paragraph(doc,
        "Los siguientes OSO aplican según el SAIL determinado. El nivel de robustez "
        "requerido (sin –, bajo, medio, alto) se indica para cada OSO.")

    oso_rows = _build_oso_table(sail_value, sora)
    _add_table(doc,
        headers=["OSO #", "Descripción", "Robustez requerida", "Estado"],
        rows=oso_rows,
    )

    doc.add_page_break()

    # ─────────────────────────────────────────────────────────────────────────
    # 6. DETALLE DE ESPACIOS AÉREOS AFECTADOS
    # ─────────────────────────────────────────────────────────────────────────
    _heading(doc, "6. Detalle de Espacios Aéreos Afectados (datos ENAIRE)")

    if not airspaces:
        _paragraph(doc, "No se detectaron espacios aéreos intersectantes con el área de operación.", italic=True)
    else:
        rows_air = []
        for feat in airspaces:
            p = feat.get("properties", {})
            rows_air.append([
                p.get("DESIGNADOR", ""),
                p.get("TIPO_ESPACIO", p.get("layer_type", "")),
                p.get("CLASE", ""),
                f"{p.get('LIMITE_INF', '')} {p.get('UNIDAD_INF', '')}",
                f"{p.get('LIMITE_SUP', '')} {p.get('UNIDAD_SUP', '')}",
                p.get("HORARIO", "H24"),
                f"{p.get('intersection_area_km2', 0):.3f}",
                p.get("NOMBRE", ""),
            ])
        _add_table(doc,
            headers=[
                "Designador", "Tipo", "Clase",
                "Límite Inf.", "Límite Sup.", "Horario",
                "Intersección (km²)", "Nombre",
            ],
            rows=rows_air,
        )

    # ─────────────────────────────────────────────────────────────────────────
    # 7. COORDINACIONES Y AUTORIZACIONES
    # ─────────────────────────────────────────────────────────────────────────
    _heading(doc, "7. Coordinaciones y Autorizaciones Requeridas")

    coord_rows = _build_coordination_rows(airspaces, sora)
    if coord_rows:
        _add_table(doc,
            headers=["Organismo", "Tipo coordinación", "Referencia", "Estado"],
            rows=coord_rows,
        )
    else:
        _paragraph(doc, "No se identifican coordinaciones obligatorias con ATC o autoridades "
                         "militares para el espacio aéreo analizado.", italic=True)

    # ─────────────────────────────────────────────────────────────────────────
    # 8. CONCLUSIONES
    # ─────────────────────────────────────────────────────────────────────────
    doc.add_page_break()
    _heading(doc, "8. Conclusiones")

    conclusions = sora.get("conclusions", "")
    if not conclusions:
        conclusions = (
            f"Tras la aplicación de la metodología SORA 2.5 a la operación '{op_name}', "
            f"se ha obtenido un nivel SAIL {sail_value}. "
            f"El análisis de espacio aéreo con datos ENAIRE ha identificado "
            f"{result.get('total_intersecting', 0)} espacio(s) aéreo(s) intersectante(s). "
            f"Se requiere cumplir con los OSO indicados en la sección 5 y obtener las "
            f"autorizaciones correspondientes antes de iniciar la operación."
        )
    _paragraph(doc, conclusions)

    doc.add_paragraph()

    # Firmas
    _heading(doc, "9. Firmas", level=2)
    _add_table(doc,
        headers=["Rol", "Nombre", "Firma", "Fecha"],
        rows=[
            ["Autor del estudio",   operator.get("contact", ""), "", str(date.today())],
            ["Responsable RPAS",    operator.get("rpas_responsible", ""), "", ""],
            ["Jefe de Operaciones", operator.get("ops_manager", ""), "", ""],
        ],
    )

    # ── Guardar en buffer ──────────────────────────────────────────────────────
    buf = io.BytesIO()
    doc.save(buf)
    buf.seek(0)
    return buf.read()


def _build_oso_table(sail: str, sora: dict) -> list[list[str]]:
    """
    Tabla OSO simplificada por SAIL. En producción debería completarse
    con todos los OSOs 1-24 de SORA 2.5 y sus niveles de robustez.
    """
    # Niveles de robustez por SAIL (simplificado para OSOs clave)
    level_map = {
        "SAIL I":   ["–",    "–",    "–",    "Bajo", "–",    "–"],
        "SAIL II":  ["Bajo", "Bajo", "–",    "Bajo", "Bajo", "–"],
        "SAIL III": ["Bajo", "Bajo", "Bajo", "Med",  "Bajo", "Bajo"],
        "SAIL IV":  ["Med",  "Med",  "Bajo", "Alto", "Med",  "Med"],
        "SAIL V":   ["Alto", "Alto", "Med",  "Alto", "Alto", "Alto"],
        "SAIL VI":  ["Alto", "Alto", "Alto", "Alto", "Alto", "Alto"],
    }
    robustez = level_map.get(sail, ["–"] * 6)
    oso_list = sora.get("oso_status", {})

    osos = [
        ("OSO#01", "Asegurar la competencia del personal involucrado en las operaciones UAS"),
        ("OSO#02", "Asegurar que el UAS es apto para la operación"),
        ("OSO#03", "Libro de vuelo UAS y mantenimiento de registros"),
        ("OSO#04", "Asegurar que el U-Space / UTM soporta operaciones seguras"),
        ("OSO#05", "Definición del volumen operacional geográfico"),
        ("OSO#06", "Garantizar la separación del UAS de personas, vehículos y obstáculos"),
        ("OSO#07", "Reducción del impacto en caso de emergencia"),
        ("OSO#08", "Asegurar que el UAS está diseñado para soportar las condiciones"),
        ("OSO#09", "Diseño del enlace de mando y control (C2) seguro"),
        ("OSO#10", "Operaciones en condiciones meteorológicas seguras (VMC/IMC)"),
        ("OSO#11", "Detección y evitación (DAA) para operaciones en espacio aéreo controlado"),
        ("OSO#12", "Gestión de emergencias del UAS"),
    ]

    rows = []
    for i, (oso_id, oso_desc) in enumerate(osos):
        rob = robustez[i] if i < len(robustez) else "–"
        estado = oso_list.get(oso_id, "Pendiente de evaluación")
        rows.append([oso_id, oso_desc, rob, estado])

    return rows


def _build_coordination_rows(airspaces: list[dict], sora: dict) -> list[list[str]]:
    """Determina coordinaciones ATC/militares necesarias."""
    rows = []
    seen = set()
    for feat in airspaces:
        p = feat.get("properties", {})
        tipo = p.get("TIPO_ESPACIO", p.get("layer_type", ""))
        desig = p.get("DESIGNADOR", "")

        if tipo in ("CTR", "TMA", "CTA") and "ATC" not in seen:
            seen.add("ATC")
            rows.append([
                "ENAIRE ACC/APP", f"Autorización ATC – {tipo} {desig}",
                "Plan de vuelo UAS / Coordinación telefónica", "Pendiente",
            ])
        if tipo in ("R", "D") and "MIL" not in seen:
            seen.add("MIL")
            rows.append([
                "Autoridad Militar", f"Autorización zona {tipo} {desig}",
                "Solicitud formal a MAICC", "Pendiente",
            ])
        if tipo == "P":
            rows.append([
                "AESA / DGAC", f"Excepción zona Prohibida {desig}",
                "Resolución de exención (art. X RD 1036/2017)", "Requiere estudio legal",
            ])

    return rows
