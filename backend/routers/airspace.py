"""
routers/airspace.py
────────────────────
Router FastAPI que actúa como proxy hacia ENAIRE y ejecuta el
análisis de intersección geoespacial con Shapely.
"""

import logging
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from services.enaire_client import get_uas_zones_in_bbox
from services.intersection  import analyze_intersections

logger = logging.getLogger(__name__)
router = APIRouter()


# ─── Schemas ──────────────────────────────────────────────────────────────────

class GeoJSONGeometry(BaseModel):
    type: str
    coordinates: Any


class IntersectRequest(BaseModel):
    """
    Cuerpo de la petición POST /api/airspace/intersect
    """
    operation_area: GeoJSONGeometry = Field(
        ..., description="Polígono del área de operación (GeoJSON Geometry)"
    )
    flight_path: GeoJSONGeometry | None = Field(
        None, description="Ruta de vuelo (GeoJSON LineString), opcional"
    )
    flight_path_buffer_m: float = Field(
        100.0, description="Buffer lateral de la ruta en metros"
    )
    bbox: list[float] = Field(
        ..., description="[min_lng, min_lat, max_lng, max_lat] del área de búsqueda"
    )


class BBoxRequest(BaseModel):
    """Petición para obtener espacios aéreos en bounding box (sin análisis de intersección)."""
    bbox: list[float] = Field(
        ..., description="[min_lng, min_lat, max_lng, max_lat]"
    )


# ─── Endpoints ────────────────────────────────────────────────────────────────

@router.post("/intersect")
async def intersect_airspaces(req: IntersectRequest) -> dict[str, Any]:
    """
    1. Consulta ENAIRE para el bounding box proporcionado.
    2. Calcula intersecciones con el área de operación usando Shapely.
    3. Devuelve los espacios afectados y el ARC estimado.
    """
    if len(req.bbox) != 4:
        raise HTTPException(400, "bbox debe contener exactamente 4 valores: [min_lng, min_lat, max_lng, max_lat]")

    min_lng, min_lat, max_lng, max_lat = req.bbox

    # 1. Obtener espacios aéreos de ENAIRE
    logger.info("Consultando ENAIRE para bbox: %s", req.bbox)
    try:
        airspace_features = await get_uas_zones_in_bbox(min_lng, min_lat, max_lng, max_lat)
    except Exception as e:
        logger.error("Error consultando ENAIRE: %s", e)
        raise HTTPException(502, f"Error al consultar la API de ENAIRE: {e}")

    # 2. Análisis de intersección
    analysis = analyze_intersections(
        operation_area_geojson = req.operation_area.model_dump(),
        flight_path_geojson    = req.flight_path.model_dump() if req.flight_path else None,
        flight_path_buffer_m   = req.flight_path_buffer_m,
        airspace_features      = airspace_features,
    )

    return {
        "analysis": analysis,
        "raw_airspaces": airspace_features,   # todos los del bbox
        "intersecting_airspaces": analysis.get("intersecting_airspaces", []),
    }


@router.post("/fetch")
async def fetch_airspaces(req: BBoxRequest) -> dict[str, Any]:
    """
    Solo obtiene los espacios aéreos en el bbox sin calcular intersección.
    Útil para rendering inicial del mapa.
    """
    if len(req.bbox) != 4:
        raise HTTPException(400, "bbox inválido")

    min_lng, min_lat, max_lng, max_lat = req.bbox
    try:
        features = await get_uas_zones_in_bbox(min_lng, min_lat, max_lng, max_lat)
    except Exception as e:
        raise HTTPException(502, f"Error ENAIRE: {e}")

    return {
        "type": "FeatureCollection",
        "features": features,
        "total": len(features),
    }
