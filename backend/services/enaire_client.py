"""
services/enaire_client.py
─────────────────────────
Cliente para las APIs públicas de ENAIRE:

1. Drones API (REST JSON):
   POST https://drones.enaire.es/api/uas-zones/filter
   → Zonas UAS (geofences, CTR, ED-D, etc.)

2. Insignia WFS (ArcGIS REST):
   https://insignia.enaire.es/arcgis/rest/services/Aeronautica/
   → Espacios aéreos adicionales (TMA, CTR, CTA, P, R, D)

Nota sobre CORS: Ambas APIs generan errores CORS en llamadas directas
desde el navegador. Este módulo actúa de proxy backend para evitarlo.
"""

import httpx
import logging
from typing import Any

logger = logging.getLogger(__name__)

# ─── Endpoints ────────────────────────────────────────────────────────────────
ENAIRE_UAS_FILTER_URL = "https://drones.enaire.es/api/uas-zones/filter"
ENAIRE_UAS_ZONES_URL  = "https://drones.enaire.es/api/uas-zones"

# ArcGIS REST de Insignia – Servicio de Espacios Aéreos
INSIGNIA_BASE  = (
    "https://insignia.enaire.es/arcgis/rest/services/"
    "Aeronautica/Espacios_Aereos_Aeronautica/MapServer"
)
# Layer IDs relevantes en el MapService de Insignia:
# 0 → Zonas Prohibidas (P)  1 → Zonas Restringidas (R)
# 2 → Zonas Peligrosas (D)  3 → CTR  4 → TMA  5 → CTA  6 → FIR/UIR
INSIGNIA_LAYER_MAP = {
    "P": 0, "R": 1, "D": 2, "CTR": 3, "TMA": 4, "CTA": 5,
}

TIMEOUT = httpx.Timeout(30.0, connect=10.0)
HEADERS = {
    "User-Agent": "SORA-Tool/1.0 (contact@example.com)",
    "Accept": "application/json",
}


async def get_uas_zones_in_bbox(
    min_lng: float, min_lat: float,
    max_lng: float, max_lat: float,
) -> list[dict[str, Any]]:
    """
    Consulta las zonas UAS de Enaire Drones API dentro de un bounding box.
    Devuelve una lista de features GeoJSON.
    """
    payload = {
        "airspaceVolume": {
            "horizontalProjection": {
                "type": "Polygon",
                "coordinates": [[
                    [min_lng, min_lat],
                    [max_lng, min_lat],
                    [max_lng, max_lat],
                    [min_lng, max_lat],
                    [min_lng, min_lat],
                ]]
            }
        }
    }

    async with httpx.AsyncClient(timeout=TIMEOUT, headers=HEADERS) as client:
        try:
            resp = await client.post(ENAIRE_UAS_FILTER_URL, json=payload)
            resp.raise_for_status()
            data = resp.json()
            # La API devuelve {"UASZoneList": [...]} o similar
            zones = data.get("UASZoneList", data.get("features", []))
            return _normalize_uas_zones(zones)

        except httpx.HTTPStatusError as e:
            logger.warning(
                "Enaire Drones API devolvió %s – usando fallback Insignia",
                e.response.status_code,
            )
            return await get_airspaces_from_insignia(min_lng, min_lat, max_lng, max_lat)

        except Exception as e:
            logger.error("Error consultando Enaire Drones API: %s", e)
            return await get_airspaces_from_insignia(min_lng, min_lat, max_lng, max_lat)


async def get_airspaces_from_insignia(
    min_lng: float, min_lat: float,
    max_lng: float, max_lat: float,
    layer_ids: list[int] | None = None,
) -> list[dict[str, Any]]:
    """
    Consulta el servidor ArcGIS REST de Insignia (ENAIRE) usando
    la operación 'query' con un envelope geográfico.
    Combina múltiples capas (P, R, D, CTR, TMA, CTA).
    """
    if layer_ids is None:
        layer_ids = list(INSIGNIA_LAYER_MAP.values())

    layer_type_map = {v: k for k, v in INSIGNIA_LAYER_MAP.items()}
    results: list[dict[str, Any]] = []

    async with httpx.AsyncClient(timeout=TIMEOUT, headers=HEADERS) as client:
        for layer_id in layer_ids:
            url = f"{INSIGNIA_BASE}/{layer_id}/query"
            params = {
                "geometry": f"{min_lng},{min_lat},{max_lng},{max_lat}",
                "geometryType": "esriGeometryEnvelope",
                "spatialRel": "esriSpatialRelIntersects",
                "inSR": 4326,
                "outSR": 4326,
                "outFields": (
                    "DESIGNADOR,TIPO_ESPACIO,LIMITE_INF,LIMITE_SUP,"
                    "UNIDAD_INF,UNIDAD_SUP,CLASE,HORARIO,NOMBRE"
                ),
                "returnGeometry": "true",
                "f": "geojson",
            }
            try:
                resp = await client.get(url, params=params)
                resp.raise_for_status()
                data = resp.json()
                features = data.get("features", [])
                # Enriquece con tipo de capa
                for feat in features:
                    feat.setdefault("properties", {})["layer_type"] = (
                        layer_type_map.get(layer_id, "UNKNOWN")
                    )
                results.extend(features)
            except Exception as e:
                logger.warning(
                    "Error en capa Insignia %s (id=%d): %s",
                    layer_type_map.get(layer_id), layer_id, e,
                )

    return results


def _normalize_uas_zones(zones: list[dict]) -> list[dict]:
    """
    Convierte el formato propietario de Enaire Drones API
    a features GeoJSON estándar para uniformidad con Insignia.
    """
    normalized = []
    for zone in zones:
        # Estructura de la Drones API de Enaire
        av = zone.get("airspaceVolume", {})
        geom = av.get("horizontalProjection")
        props = zone.get("reason", [{}])[0] if zone.get("reason") else {}

        if not geom:
            continue

        normalized.append({
            "type": "Feature",
            "geometry": geom,
            "properties": {
                "DESIGNADOR": zone.get("identifier", ""),
                "TIPO_ESPACIO": zone.get("type", "UAS"),
                "LIMITE_INF": av.get("lowerLimit", 0),
                "LIMITE_SUP": av.get("upperLimit", 0),
                "UNIDAD_INF": av.get("lowerLimitUom", "M"),
                "UNIDAD_SUP": av.get("upperLimitUom", "M"),
                "CLASE": zone.get("uSpaceClass", ""),
                "HORARIO": zone.get("applicability", "H24"),
                "NOMBRE": props.get("purpose", zone.get("name", "")),
                "layer_type": zone.get("type", "UAS"),
                "source": "ENAIRE_DRONES_API",
            },
        })
    return normalized
