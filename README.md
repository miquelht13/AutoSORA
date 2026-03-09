# SORA 2.5 Tool – Web App

Herramienta web para automatizar estudios de riesgo SORA 2.5 (EASA) con datos geoespaciales aeronáuticos oficiales de ENAIRE.

---

## 🏗 Arquitectura

```
sora-app/
├── backend/                    # FastAPI (Python 3.11+)
│   ├── main.py                 # Aplicación principal
│   ├── requirements.txt
│   ├── routers/
│   │   ├── airspace.py         # POST /api/airspace/intersect
│   │   └── report.py           # POST /api/report/generate
│   └── services/
│       ├── enaire_client.py    # Proxy hacia ENAIRE (Drones API + Insignia WFS)
│       ├── intersection.py     # Análisis geoespacial (Shapely)
│       └── word_generator.py   # Generación .docx (python-docx)
│
└── frontend/                   # React + Vite
    └── src/
        ├── App.jsx              # Layout 3 columnas + barra de estado
        ├── api/client.js        # Axios – llamadas al backend
        └── components/
            ├── SoraForm.jsx     # Formulario SORA 2.5 completo (5 secciones)
            ├── MapView.jsx      # Leaflet + Leaflet.draw + capas ENAIRE
            └── AirspaceResults.jsx  # Panel análisis de intersección
```

---

## 🔌 Stack Tecnológico

| Capa | Tecnología | Justificación |
|---|---|---|
| Frontend UI | React 18 + Vite | SPA rápida, HMR en dev |
| Mapas | React-Leaflet + Leaflet.draw | Libre, ligero, plugins maduros |
| Estilos | Tailwind CSS | Utility-first, sin CSS custom |
| HTTP client | Axios | Interceptores, manejo de blobs |
| Backend | FastAPI (Python) | Async nativo, OpenAPI automático |
| GIS | Shapely 2.x | Análisis geoespacial robusto |
| Proxy ENAIRE | httpx (async) | Resuelve CORS, retry automático |
| Word | python-docx | Control total del .docx |

---

## 🔗 APIs de ENAIRE

### 1. Drones API (REST JSON) – Principal
```
POST https://drones.enaire.es/api/uas-zones/filter
Content-Type: application/json

{
  "airspaceVolume": {
    "horizontalProjection": { "type": "Polygon", "coordinates": [...] }
  }
}
```
- **Auth:** No requiere autenticación (API pública)
- **CORS:** Bloqueado desde navegador → **todo pasa por el proxy FastAPI**
- **Respuesta:** `{ "UASZoneList": [...] }` con zonas UAS geofence

### 2. Insignia ArcGIS REST – Fallback y capas aeronáuticas
```
GET https://insignia.enaire.es/arcgis/rest/services/Aeronautica/
    Espacios_Aereos_Aeronautica/MapServer/{LAYER_ID}/query
    ?geometry={bbox}&geometryType=esriGeometryEnvelope
    &outSR=4326&outFields=*&returnGeometry=true&f=geojson
```

| Layer ID | Tipo |
|---|---|
| 0 | Zonas Prohibidas (P) |
| 1 | Zonas Restringidas (R) |
| 2 | Zonas Peligrosas (D) |
| 3 | CTR |
| 4 | TMA |
| 5 | CTA |

### 3. WMS informativo (fondo del mapa)
```
https://drones.enaire.es/geoserver/enaire/wms
  ?layers=enaire:uas_zones&format=image/png&transparent=true
```

---

## 🚀 Instalación y arranque

### Requisitos
- Python 3.11+
- Node.js 20+

### Backend

```bash
cd sora-app/backend
pip install -r requirements.txt

# Arrancar
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

Documentación interactiva disponible en: `http://localhost:8000/docs`

### Frontend

```bash
cd sora-app/frontend
npm install
npm run dev
```

Aplicación en: `http://localhost:5173`

> El proxy Vite (`vite.config.js`) redirige `/api/*` → `http://localhost:8000/api/*`

---

## 📋 Flujo de datos completo

```
Usuario rellena formulario SORA 2.5
        │
        ▼
Usuario dibuja polígono (área) y/o polyline (ruta) en el mapa Leaflet
        │
        ▼ (automático al cerrar el polígono)
Frontend → POST /api/airspace/intersect
  {
    operation_area: { GeoJSON Polygon },
    flight_path: { GeoJSON LineString } | null,
    flight_path_buffer_m: 100,
    bbox: [min_lng, min_lat, max_lng, max_lat]
  }
        │
        ▼
Backend:
  1. enaire_client.py → GET/POST ENAIRE APIs
  2. intersection.py  → Shapely intersects()
  3. Devuelve: { analysis: {...}, intersecting_airspaces: [...], raw_airspaces: [...] }
        │
        ▼
Frontend:
  - Renderiza capas GeoJSON en Leaflet (colores por tipo)
  - Panel lateral muestra ARC estimado + lista de espacios afectados
  - ARC auto-rellena el formulario
        │
        ▼ (botón "Generar Informe")
Frontend → POST /api/report/generate
  {
    sora_data: { todos los campos del formulario },
    analysis_result: { de Shapely },
    airspaces: [ espacios intersectantes ],
    operator_info: { empresa, responsable, ... }
  }
        │
        ▼
Backend → word_generator.py → .docx (40-80 KB)
        │
        ▼
Browser descarga: SORA_2.5_{nombre_operacion}.docx
```

---

## 📄 Estructura del informe SORA 2.5 generado

1. **Portada** – nombre operación, operador, fecha, versión
2. **ConOps** – categoría EASA, parámetros de vuelo, descripción UAS
3. **GRC** – entorno, mitigaciones M1/M2, GRC intrínseco → residual
4. **ARC** – análisis ENAIRE, mitigaciones tácticas, ARC residual
5. **SAIL** – tabla automática (§C.5 SORA 2.5)
6. **OSOs** – tabla de requisitos operacionales con nivel de robustez
7. **Espacios aéreos** – tabla detallada con datos de ENAIRE
8. **Coordinaciones** – ATC, autoridades militares, AESA
9. **Conclusiones + Firmas**

---

## 🔧 Variables de entorno (backend)

Crear `.env` en `/backend`:

```env
ALLOWED_ORIGINS=http://localhost:5173,https://tudominio.com
```

---

## 📝 Notas de producción

- **ENAIRE API disponibilidad:** Las APIs públicas de ENAIRE pueden tener ventanas de mantenimiento. El cliente implementa fallback automático entre Drones API e Insignia.
- **Precisión GIS:** Shapely opera en coordenadas WGS84 planas. Para operaciones >100km usar pyproj + proyección UTM.
- **SORA 2.5 legal:** Esta herramienta es una ayuda al cálculo. El estudio SORA debe ser validado por un profesional habilitado y aprobado por AESA.
- **Datos offline:** Para entornos sin internet, precargar GeoJSON de ENAIRE vía script de ingesta.
