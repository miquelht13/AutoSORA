"""
services/intersection.py
────────────────────────
Análisis geoespacial de intersección entre el polígono operacional
del usuario (área de operación + buffer de la ruta) y los espacios
aéreos obtenidos de Enaire.

Usa Shapely 2.x para cálculos de geometría plana (coordenadas WGS84).
Para áreas pequeñas (<200 km²) el error de la proyección plana es <0.1%.
"""

import logging
from typing import Any

from shapely.geometry import shape, mapping
from shapely.ops import unary_union
from shapely.validation import make_valid

logger = logging.getLogger(__name__)


def _to_shapely(geojson_geom: dict):
    """Convierte geometría GeoJSON a objeto Shapely. Repara si es inválida."""
    try:
        geom = shape(geojson_geom)
        if not geom.is_valid:
            geom = make_valid(geom)
        return geom
    except Exception as e:
        logger.warning("Geometría inválida, descartando: %s", e)
        return None


def analyze_intersections(
    operation_area_geojson: dict,
    flight_path_geojson: dict | None,
    flight_path_buffer_m: float,
    airspace_features: list[dict],
) -> dict[str, Any]:
    """
    Parámetros
    ──────────
    operation_area_geojson  : Geometría GeoJSON del polígono de área de operación.
    flight_path_geojson     : Geometría GeoJSON de la ruta (LineString), opcional.
    flight_path_buffer_m    : Buffer lateral de la ruta en metros (aprox. en WGS84).
    airspace_features       : Lista de features GeoJSON de espacios aéreos.

    Retorna
    ───────
    {
        "intersecting_airspaces": [...],   # features con campo 'intersection_area_km2'
        "operation_area_km2": float,
        "has_restricted_zones": bool,
        "risk_summary": {...},
    }
    """
    # 1. Construir geometría operacional
    op_geom = _to_shapely(operation_area_geojson)
    if op_geom is None or op_geom.is_empty:
        return {"error": "Área de operación inválida o vacía"}

    # 2. Buffer de la ruta de vuelo (en grados; ~111320 m por grado de latitud)
    path_geom = None
    if flight_path_geojson and flight_path_buffer_m > 0:
        raw_path = _to_shapely(flight_path_geojson)
        if raw_path:
            buffer_deg = flight_path_buffer_m / 111_320.0
            path_geom = raw_path.buffer(buffer_deg)

    # 3. Volumen operacional total = unión del área + buffer de ruta
    if path_geom:
        operational_volume = unary_union([op_geom, path_geom])
    else:
        operational_volume = op_geom

    # Área aproximada (WGS84 plano)
    op_area_deg2 = operational_volume.area
    # Conversión grosera a km²: 1 grado² ≈ (111.32km)² = 12392 km² (varía con lat)
    op_area_km2 = op_area_deg2 * 12392

    # 4. Análisis de intersección con cada espacio aéreo
    intersecting = []
    risk_counts: dict[str, int] = {"P": 0, "R": 0, "D": 0, "CTR": 0, "TMA": 0, "CTA": 0, "UAS": 0}

    for feature in airspace_features:
        geom_data = feature.get("geometry")
        props     = feature.get("properties", {})
        if not geom_data:
            continue

        air_geom = _to_shapely(geom_data)
        if air_geom is None or not operational_volume.intersects(air_geom):
            continue

        try:
            inter = operational_volume.intersection(air_geom)
            inter_area_km2 = inter.area * 12392
        except Exception as e:
            logger.warning("Error calculando intersección: %s", e)
            inter_area_km2 = 0.0

        layer_type = props.get("layer_type", props.get("TIPO_ESPACIO", "UNKNOWN"))
        if layer_type in risk_counts:
            risk_counts[layer_type] += 1

        intersecting.append({
            **feature,
            "properties": {
                **props,
                "intersection_area_km2": round(inter_area_km2, 4),
                "intersection_pct": round(
                    (inter_area_km2 / op_area_km2 * 100) if op_area_km2 > 0 else 0, 2
                ),
            },
        })

    # 5. Resumen de riesgo
    has_prohibited  = risk_counts["P"] > 0
    has_restricted  = risk_counts["R"] > 0 or risk_counts["D"] > 0
    has_controlled  = risk_counts["CTR"] > 0 or risk_counts["TMA"] > 0 or risk_counts["CTA"] > 0

    arc_initial = _estimate_arc(has_prohibited, has_restricted, has_controlled)

    return {
        "intersecting_airspaces": intersecting,
        "total_intersecting": len(intersecting),
        "operation_area_km2": round(op_area_km2, 4),
        "has_restricted_zones": has_prohibited or has_restricted,
        "risk_counts": risk_counts,
        "arc_initial": arc_initial,
        "risk_summary": {
            "prohibited_zones": risk_counts["P"],
            "restricted_zones": risk_counts["R"],
            "danger_zones": risk_counts["D"],
            "controlled_airspace": risk_counts["CTR"] + risk_counts["TMA"] + risk_counts["CTA"],
            "uas_zones": risk_counts["UAS"],
        },
    }


def _estimate_arc(prohibited: bool, restricted: bool, controlled: bool) -> str:
    """
    Estimación preliminar del Air Risk Class (ARC) según SORA 2.5.
    ARC-a: espacio aéreo no controlado sin zonas especiales
    ARC-b: espacio aéreo controlado o zonas peligrosas/restringidas
    ARC-c: zonas prohibidas o ATM muy denso
    ARC-d: operaciones en espacio aéreo de alto tráfico (FIR/UIR core)
    Esta lógica simplificada debe validarse manualmente con el análisis completo.
    """
    if prohibited:
        return "ARC-c (preliminar – zona prohibida detectada)"
    if restricted or controlled:
        return "ARC-b (preliminar – zona controlada/restringida)"
    return "ARC-a (preliminar – espacio no controlado)"
