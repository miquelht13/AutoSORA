/**
 * src/api/client.js
 * ─────────────────
 * Cliente Axios centralizado para todas las llamadas al backend FastAPI.
 * El proxy Vite enruta /api → http://localhost:8000 en desarrollo.
 */
import axios from 'axios'

const api = axios.create({
  baseURL: '/api',
  timeout: 30_000,
  headers: { 'Content-Type': 'application/json' },
})

// ── Interceptor de errores global ──────────────────────────────────────────
api.interceptors.response.use(
  (res) => res,
  (err) => {
    const msg =
      err.response?.data?.detail ||
      err.response?.data?.message ||
      err.message ||
      'Error de red'
    return Promise.reject(new Error(msg))
  },
)

// ── Endpoints de espacios aéreos ───────────────────────────────────────────

/**
 * Obtiene espacios aéreos en un bounding box y calcula intersecciones.
 * @param {Object} operationArea  GeoJSON Geometry del polígono de operación
 * @param {Object|null} flightPath GeoJSON Geometry de la ruta (LineString)
 * @param {number} bufferM  Buffer lateral de la ruta en metros
 * @param {number[]} bbox   [min_lng, min_lat, max_lng, max_lat]
 */
export async function analyzeIntersections(operationArea, flightPath, bufferM, bbox) {
  const { data } = await api.post('/airspace/intersect', {
    operation_area:         operationArea,
    flight_path:            flightPath,
    flight_path_buffer_m:   bufferM,
    bbox,
  })
  return data
}

/**
 * Solo carga espacios aéreos para el mapa (sin análisis de intersección).
 * @param {number[]} bbox  [min_lng, min_lat, max_lng, max_lat]
 */
export async function fetchAirspaces(bbox) {
  const { data } = await api.post('/airspace/fetch', { bbox })
  return data
}

// ── Endpoint de generación de informe ─────────────────────────────────────

/**
 * Solicita la generación del informe SORA 2.5 y descarga el .docx.
 * Usa responseType: 'blob' para manejar el fichero binario.
 */
export async function generateReport(payload) {
  const resp = await api.post('/report/generate', payload, {
    responseType: 'blob',
  })

  // Extraer nombre del fichero del header Content-Disposition
  const disposition = resp.headers['content-disposition'] || ''
  const match = disposition.match(/filename="?([^";\n]+)"?/)
  const filename = match ? match[1] : 'SORA_2.5_Report.docx'

  // Crear enlace de descarga temporal
  const url = URL.createObjectURL(new Blob([resp.data]))
  const a   = document.createElement('a')
  a.href     = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  setTimeout(() => { URL.revokeObjectURL(url); a.remove() }, 1000)

  return filename
}
