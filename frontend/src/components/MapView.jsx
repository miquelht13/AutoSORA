/**
 * src/components/MapView.jsx
 * ──────────────────────────
 * Mapa interactivo Leaflet con:
 *  - Herramientas de dibujo (polígono área operación + polyline ruta)
 *  - Capa WMS de ENAIRE (Insignia) para zonas UAS, CTR, P, R, D
 *  - Overlay de espacios aéreos intersectantes desde la API
 *  - Análisis automático al finalizar el dibujo
 */

import { useEffect, useRef, useCallback } from 'react'
import L from 'leaflet'
import 'leaflet-draw'
import { fetchAirspaces, analyzeIntersections } from '../api/client'

// Paleta de colores por tipo de espacio aéreo
const ZONE_STYLE = {
  P:    { color: '#C00000', fillColor: '#C00000', fillOpacity: 0.25, weight: 2, dashArray: '5,4' },
  R:    { color: '#FF7F00', fillColor: '#FF7F00', fillOpacity: 0.20, weight: 2, dashArray: '8,4' },
  D:    { color: '#E8C000', fillColor: '#E8C000', fillOpacity: 0.20, weight: 2 },
  CTR:  { color: '#005BA4', fillColor: '#005BA4', fillOpacity: 0.15, weight: 1.5, dashArray: '6,3' },
  TMA:  { color: '#6A1AE8', fillColor: '#6A1AE8', fillOpacity: 0.10, weight: 1 },
  CTA:  { color: '#1A6AE8', fillColor: '#1A6AE8', fillOpacity: 0.10, weight: 1 },
  UAS:  { color: '#1AE86A', fillColor: '#1AE86A', fillOpacity: 0.18, weight: 1.5 },
  DEFAULT: { color: '#6B7380', fillColor: '#6B7380', fillOpacity: 0.10, weight: 1 },
}

const INTERSECT_STYLE = {
  color: '#E86A1A', fillColor: '#E86A1A', fillOpacity: 0.35, weight: 2.5,
}

// ─── Popup HTML para un espacio aéreo ─────────────────────────────────────────
function buildPopup(props) {
  const inter = props.intersection_area_km2
    ? `<tr><td class="fw">Intersección</td><td>${props.intersection_area_km2} km² (${props.intersection_pct}%)</td></tr>`
    : ''
  return `
    <div style="font-family:DM Sans,sans-serif;min-width:220px;">
      <div style="background:#0D1B40;color:#fff;padding:8px 12px;border-radius:6px 6px 0 0;font-weight:700;font-size:13px;">
        ${props.DESIGNADOR || props.layer_type || 'Espacio Aéreo'}
      </div>
      <table style="width:100%;font-size:11px;padding:8px;border-collapse:collapse;">
        <style>.fw{color:#6B7380;padding-right:8px;white-space:nowrap;}</style>
        <tr><td class="fw">Tipo</td><td><b>${props.TIPO_ESPACIO || props.layer_type || '—'}</b></td></tr>
        <tr><td class="fw">Clase</td><td>${props.CLASE || '—'}</td></tr>
        <tr><td class="fw">Límite Inf.</td><td>${props.LIMITE_INF ?? '—'} ${props.UNIDAD_INF || ''}</td></tr>
        <tr><td class="fw">Límite Sup.</td><td>${props.LIMITE_SUP ?? '—'} ${props.UNIDAD_SUP || ''}</td></tr>
        <tr><td class="fw">Horario</td><td>${props.HORARIO || 'H24'}</td></tr>
        <tr><td class="fw">Nombre</td><td>${props.NOMBRE || '—'}</td></tr>
        ${inter}
      </table>
    </div>`
}

// ─── Componente principal ─────────────────────────────────────────────────────
export default function MapView({ onAnalysisComplete, bufferM = 100 }) {
  const mapRef        = useRef(null)  // Instancia L.Map
  const mapDivRef     = useRef(null)  // <div> del DOM
  const drawnItemsRef = useRef(null)  // FeatureGroup con capas dibujadas
  const airLayerRef   = useRef(null)  // FeatureGroup con capas de ENAIRE
  const operAreaRef   = useRef(null)  // Última capa de área de operación
  const flightPathRef = useRef(null)  // Última capa de ruta de vuelo

  // ── Inicialización del mapa ────────────────────────────────────────────────
  useEffect(() => {
    if (mapRef.current) return   // Ya inicializado

    const map = L.map(mapDivRef.current, {
      center:         [40.4168, -3.7038],   // Madrid por defecto
      zoom:           7,
      zoomControl:    true,
      attributionControl: true,
    })
    mapRef.current = map

    // ── Capa base OSM ──────────────────────────────────────────────────────
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap',
      maxZoom: 19,
    }).addTo(map)

    // ── Capa WMS ENAIRE Insignia ───────────────────────────────────────────
    // Proyecta las capas aeronáuticas de Insignia como fondo informativo.
    // Las capas de análisis se superponen con GeoJSON de la propia API.
    const enaireWMS = L.tileLayer.wms(
      'https://insignia.enaire.es/arcgis/rest/services/Aeronautica/' +
      'Espacios_Aereos_Aeronautica/MapServer/export',
      {
        layers:      '',         // El MapServer usa parámetros REST, no WMS estándar
        format:      'image/png',
        transparent: true,
        opacity:     0.5,
        attribution: '© ENAIRE Insignia',
        // Alternativa: usar la URL de WMS estándar si está disponible
      }
    )
    // Nota: Si el WMS no responde (CORS/auth), simplemente no añadir al mapa
    // y usar solo los datos GeoJSON de la API proxy.

    // ── Capa WMS pública de Enaire Drones ─────────────────────────────────
    // URL de WMS para la capa UAS de Enaire (pública, sin auth)
    const enaireUasWMS = L.tileLayer.wms(
      'https://drones.enaire.es/geoserver/enaire/wms',
      {
        layers: 'enaire:uas_zones',
        format: 'image/png',
        transparent: true,
        opacity: 0.4,
        attribution: '© ENAIRE Drones',
        errorTileUrl: '',  // Ignorar tiles que fallen
      }
    )

    // Intentar añadir WMS (falla silenciosamente si no está disponible)
    try { enaireUasWMS.addTo(map) } catch (_) {}

    // ── FeatureGroups ──────────────────────────────────────────────────────
    const drawnItems = new L.FeatureGroup()
    const airLayer   = new L.FeatureGroup()
    drawnItemsRef.current = drawnItems
    airLayerRef.current   = airLayer
    drawnItems.addTo(map)
    airLayer.addTo(map)

    // ── Control de capas ───────────────────────────────────────────────────
    L.control.layers(
      { 'OpenStreetMap': L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OSM' }) },
      {
        'Tu área de operación': drawnItems,
        'Espacios aéreos ENAIRE': airLayer,
      },
      { collapsed: false }
    ).addTo(map)

    // ── Control de dibujo (Leaflet.draw) ──────────────────────────────────
    const drawControl = new L.Control.Draw({
      edit: {
        featureGroup: drawnItems,
        remove: true,
      },
      draw: {
        polygon: {
          allowIntersection: false,
          showArea: true,
          shapeOptions: {
            color: '#005BA4',
            fillColor: '#005BA4',
            fillOpacity: 0.2,
            weight: 2.5,
          },
          tooltip: { start: 'Haz clic para definir el área de operación', cont: 'Continúa dibujando', end: 'Cierra el polígono' },
        },
        polyline: {
          shapeOptions: { color: '#E86A1A', weight: 3 },
          tooltip: { start: 'Haz clic para definir la ruta de vuelo', cont: 'Añade puntos', end: 'Doble clic para finalizar' },
        },
        rectangle: false,
        circle:    false,
        marker:    false,
        circlemarker: false,
      },
    })
    map.addControl(drawControl)

    // ── Leyenda ────────────────────────────────────────────────────────────
    addLegend(map)

    return () => {
      map.remove()
      mapRef.current = null
    }
  }, [])

  // ── Listener para eventos de dibujo ──────────────────────────────────────
  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    const onCreated = async (e) => {
      const layer = e.layer
      const type  = e.layerType

      // Clasificar capa dibujada
      if (type === 'polygon') {
        operAreaRef.current = layer
        layer.options.className = 'operation-area'
      } else if (type === 'polyline') {
        flightPathRef.current = layer
      }

      drawnItemsRef.current.addLayer(layer)

      // Disparar análisis cuando hay un polígono de área
      if (operAreaRef.current) {
        await runAnalysis(map)
      }
    }

    const onEdited  = async () => { if (operAreaRef.current) await runAnalysis(map) }
    const onDeleted = () => {
      // Si se borra el polígono principal, limpiar resultado
      if (!drawnItemsRef.current.hasLayer(operAreaRef.current)) {
        operAreaRef.current = null
        airLayerRef.current.clearLayers()
        onAnalysisComplete?.(null)
      }
    }

    map.on(L.Draw.Event.CREATED, onCreated)
    map.on(L.Draw.Event.EDITED,  onEdited)
    map.on(L.Draw.Event.DELETED, onDeleted)

    return () => {
      map.off(L.Draw.Event.CREATED, onCreated)
      map.off(L.Draw.Event.EDITED,  onEdited)
      map.off(L.Draw.Event.DELETED, onDeleted)
    }
  }, [bufferM, onAnalysisComplete])

  // ── Función principal de análisis ─────────────────────────────────────────
  const runAnalysis = useCallback(async (map) => {
    const opLayer = operAreaRef.current
    if (!opLayer) return

    const opGeoJSON    = opLayer.toGeoJSON().geometry
    const pathLayer    = flightPathRef.current
    const pathGeoJSON  = pathLayer ? pathLayer.toGeoJSON().geometry : null

    // Calcular bbox
    const bounds   = drawnItemsRef.current.getBounds()
    const bbox = [
      bounds.getWest() - 0.1,
      bounds.getSouth() - 0.1,
      bounds.getEast() + 0.1,
      bounds.getNorth() + 0.1,
    ]

    try {
      onAnalysisComplete?.({ loading: true })

      const result = await analyzeIntersections(opGeoJSON, pathGeoJSON, bufferM, bbox)

      // Renderizar espacios aéreos en el mapa
      renderAirspaces(result.raw_airspaces || [], result.intersecting_airspaces || [])

      onAnalysisComplete?.({
        ...result,
        loading: false,
        operationGeoJSON: opGeoJSON,
        flightPathGeoJSON: pathGeoJSON,
      })

    } catch (err) {
      console.error('Error en análisis ENAIRE:', err)
      onAnalysisComplete?.({ error: err.message, loading: false })
    }
  }, [bufferM, onAnalysisComplete])

  // ── Renderizar capas de espacios aéreos ───────────────────────────────────
  const renderAirspaces = (allFeatures, intersecting) => {
    const airLayer = airLayerRef.current
    airLayer.clearLayers()

    const intersectingIds = new Set(
      intersecting.map(f => f.properties?.DESIGNADOR).filter(Boolean)
    )

    allFeatures.forEach((feature) => {
      if (!feature.geometry) return
      const props     = feature.properties || {}
      const tipo      = props.layer_type || props.TIPO_ESPACIO || 'DEFAULT'
      const isIntersect = intersectingIds.has(props.DESIGNADOR)
      const style     = isIntersect ? INTERSECT_STYLE : (ZONE_STYLE[tipo] || ZONE_STYLE.DEFAULT)

      try {
        const layer = L.geoJSON(feature, {
          style: () => style,
          pointToLayer: () => null,
        })
        layer.bindPopup(buildPopup(
          isIntersect
            ? intersecting.find(f => f.properties?.DESIGNADOR === props.DESIGNADOR)?.properties || props
            : props
        ))
        airLayer.addLayer(layer)
      } catch (_) {}
    })
  }

  return (
    <div className="relative w-full h-full">
      <div ref={mapDivRef} className="w-full h-full rounded-xl overflow-hidden" />

      {/* Instrucciones flotantes */}
      <div className="absolute top-3 left-3 z-[1000] bg-white/95 backdrop-blur rounded-lg shadow-md px-3 py-2 text-xs text-navy max-w-[200px]">
        <div className="font-bold mb-1 text-sky">Instrucciones</div>
        <div>🔷 <b>Polígono</b>: área de operación</div>
        <div>📍 <b>Línea</b>: ruta de vuelo</div>
        <div className="mt-1 text-slate">Los espacios aéreos ENAIRE se cargan automáticamente</div>
      </div>
    </div>
  )
}

// ─── Leyenda del mapa ─────────────────────────────────────────────────────────
function addLegend(map) {
  const legend = L.control({ position: 'bottomright' })
  legend.onAdd = () => {
    const div = L.DomUtil.create('div', 'leaflet-bar')
    div.style.cssText = `
      background:white;padding:10px 14px;border-radius:8px;
      font-family:DM Sans,sans-serif;font-size:11px;min-width:160px;
      box-shadow:0 2px 8px rgba(0,0,0,.15);
    `
    div.innerHTML = `
      <div style="font-weight:700;color:#0D1B40;margin-bottom:6px;">Leyenda ENAIRE</div>
      ${Object.entries({
        P:    ['#C00000', 'Zona Prohibida (P)'],
        R:    ['#FF7F00', 'Zona Restringida (R)'],
        D:    ['#E8C000', 'Zona Peligrosa (D)'],
        CTR:  ['#005BA4', 'CTR – Espacio Controlado'],
        TMA:  ['#6A1AE8', 'TMA / CTA'],
        UAS:  ['#1AE86A', 'Zona UAS / Geofence'],
      }).map(([, [color, label]]) =>
        `<div style="display:flex;align-items:center;gap:6px;margin:3px 0;">
          <span style="width:14px;height:14px;background:${color};border-radius:3px;opacity:.8;flex-shrink:0;"></span>
          <span style="color:#1a1a2e;">${label}</span>
        </div>`
      ).join('')}
      <div style="display:flex;align-items:center;gap:6px;margin:5px 0 0;border-top:1px solid #eee;padding-top:5px;">
        <span style="width:14px;height:14px;background:#E86A1A;border-radius:3px;flex-shrink:0;"></span>
        <span style="color:#E86A1A;font-weight:600;">Intersección detectada</span>
      </div>`
    return div
  }
  legend.addTo(map)
}
