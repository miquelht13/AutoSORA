/**
 * src/components/AirspaceResults.jsx
 * ────────────────────────────────────
 * Panel lateral que muestra el resultado del análisis de intersección
 * con los espacios aéreos de ENAIRE: resumen de riesgo, ARC estimado
 * y tabla detallada de espacios afectados.
 */

import { AlertTriangle, CheckCircle, Loader2, MapPin, ShieldAlert, ShieldCheck } from 'lucide-react'

// ─── Chip de tipo de espacio aéreo ────────────────────────────────────────────
const TYPE_COLORS = {
  P:   'bg-red-100 text-red-800 border-red-300',
  R:   'bg-orange-100 text-orange-800 border-orange-300',
  D:   'bg-yellow-100 text-yellow-800 border-yellow-300',
  CTR: 'bg-blue-100 text-blue-800 border-blue-300',
  TMA: 'bg-purple-100 text-purple-800 border-purple-300',
  CTA: 'bg-indigo-100 text-indigo-800 border-indigo-300',
  UAS: 'bg-green-100 text-green-800 border-green-300',
}
const TypeChip = ({ type }) => (
  <span className={`text-[10px] font-bold border rounded px-1.5 py-0.5 ${TYPE_COLORS[type] || 'bg-gray-100 text-gray-700 border-gray-300'}`}>
    {type}
  </span>
)

// ─── ARC Badge ────────────────────────────────────────────────────────────────
const ARC_COLORS = {
  'ARC-a': 'bg-green-500', 'ARC-b': 'bg-yellow-400',
  'ARC-c': 'bg-orange-500', 'ARC-d': 'bg-red-600',
}
const ArcBadge = ({ arc }) => {
  const code = arc?.split(' ')[0] || ''
  return (
    <span className={`font-mono font-bold text-white text-sm px-3 py-1 rounded-full ${ARC_COLORS[code] || 'bg-gray-400'}`}>
      {arc || '—'}
    </span>
  )
}

// ─── Main component ────────────────────────────────────────────────────────────
export default function AirspaceResults({ result }) {
  if (!result) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-center text-slate px-6 py-12">
        <MapPin size={40} className="mb-3 opacity-30" />
        <p className="text-sm font-semibold text-navy mb-1">Sin análisis</p>
        <p className="text-xs">Dibuja el área de operación en el mapa para analizar los espacios aéreos de ENAIRE</p>
      </div>
    )
  }

  if (result.loading) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-3 text-slate">
        <Loader2 size={36} className="animate-spin text-sky" />
        <p className="text-sm font-semibold">Consultando ENAIRE…</p>
        <p className="text-xs text-center px-4">Obteniendo espacios aéreos y calculando intersecciones</p>
      </div>
    )
  }

  if (result.error) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-center px-6 py-8">
        <AlertTriangle size={40} className="text-orange mb-3" />
        <p className="text-sm font-bold text-navy mb-1">Error al consultar ENAIRE</p>
        <p className="text-xs text-slate">{result.error}</p>
        <p className="text-xs text-slate mt-2">Comprueba la conexión al backend o intenta de nuevo</p>
      </div>
    )
  }

  const analysis   = result.analysis || {}
  const intersecting = result.intersecting_airspaces || []
  const riskSum    = analysis.risk_summary || {}
  const hasRisk    = analysis.has_restricted_zones

  return (
    <div className="h-full overflow-y-auto flex flex-col gap-4 p-1">

      {/* ── Resumen de riesgo ── */}
      <div className={`rounded-xl p-4 border-2 ${hasRisk ? 'bg-orange-50 border-orange' : 'bg-green-50 border-green-400'}`}>
        <div className="flex items-center gap-2 mb-2">
          {hasRisk
            ? <ShieldAlert size={20} className="text-orange" />
            : <ShieldCheck size={20} className="text-green-600" />
          }
          <span className="font-bold text-sm text-navy">
            {hasRisk ? 'Zonas de riesgo detectadas' : 'Sin zonas de riesgo significativo'}
          </span>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs text-slate">ARC estimado:</span>
          <ArcBadge arc={analysis.arc_initial} />
        </div>
        <div className="mt-2 text-xs text-slate">
          Área de operación: <b>{analysis.operation_area_km2?.toFixed(3)} km²</b>
          {' · '}
          Espacios afectados: <b>{analysis.total_intersecting || 0}</b>
        </div>
      </div>

      {/* ── Grid de conteos ── */}
      <div className="grid grid-cols-3 gap-2">
        {[
          { label: 'Prohibidas', count: riskSum.prohibited_zones,  color: 'text-red-700',    bg: 'bg-red-50' },
          { label: 'Restringidas', count: riskSum.restricted_zones, color: 'text-orange-700', bg: 'bg-orange-50' },
          { label: 'Peligrosas', count: riskSum.danger_zones,       color: 'text-yellow-700', bg: 'bg-yellow-50' },
          { label: 'CTR/TMA/CTA', count: riskSum.controlled_airspace, color: 'text-blue-700', bg: 'bg-blue-50' },
          { label: 'Zonas UAS', count: riskSum.uas_zones,           color: 'text-green-700',  bg: 'bg-green-50' },
          { label: 'Total', count: analysis.total_intersecting,     color: 'text-navy',        bg: 'bg-gray-50' },
        ].map(({ label, count, color, bg }) => (
          <div key={label} className={`${bg} rounded-lg p-2.5 text-center`}>
            <div className={`text-xl font-bold font-mono ${color}`}>{count || 0}</div>
            <div className="text-[10px] text-slate leading-tight">{label}</div>
          </div>
        ))}
      </div>

      {/* ── Tabla de espacios intersectantes ── */}
      <div>
        <h3 className="text-xs font-bold text-navy uppercase tracking-wider mb-2">
          Espacios Aéreos Afectados
        </h3>
        {intersecting.length === 0 ? (
          <div className="flex items-center gap-2 text-xs text-green-700 bg-green-50 rounded-lg p-3">
            <CheckCircle size={14} />
            <span>Ningún espacio aéreo intersecta con el área de operación</span>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {intersecting.map((feat, i) => {
              const p    = feat.properties || {}
              const tipo = p.layer_type || p.TIPO_ESPACIO || 'UNKNOWN'
              const isProhibited = tipo === 'P'
              const isRestricted = ['R', 'D'].includes(tipo)

              return (
                <div
                  key={i}
                  className={`rounded-lg border p-3 ${
                    isProhibited ? 'border-red-300 bg-red-50' :
                    isRestricted ? 'border-orange-300 bg-orange-50' :
                    'border-gray-200 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-bold text-sm text-navy">
                      {p.DESIGNADOR || `Zona ${i + 1}`}
                    </span>
                    <TypeChip type={tipo} />
                  </div>
                  <div className="text-xs text-slate space-y-0.5">
                    {p.NOMBRE && <div className="text-navy font-medium">{p.NOMBRE}</div>}
                    <div className="flex gap-3">
                      <span>Inf: <b>{p.LIMITE_INF ?? '—'} {p.UNIDAD_INF || ''}</b></span>
                      <span>Sup: <b>{p.LIMITE_SUP ?? '—'} {p.UNIDAD_SUP || ''}</b></span>
                    </div>
                    <div className="flex gap-3">
                      <span>Clase: <b>{p.CLASE || '—'}</b></span>
                      <span>Horario: <b>{p.HORARIO || 'H24'}</b></span>
                    </div>
                    {p.intersection_area_km2 != null && (
                      <div className={`mt-1.5 text-xs font-semibold ${isProhibited ? 'text-red-700' : 'text-orange-700'}`}>
                        ⚠ Intersección: {p.intersection_area_km2} km² ({p.intersection_pct}%)
                      </div>
                    )}
                  </div>
                  {isProhibited && (
                    <div className="mt-2 text-[10px] bg-red-100 text-red-800 rounded px-2 py-1 font-semibold">
                      ZONA PROHIBIDA – Se requiere resolución de exención (AESA/DGAC)
                    </div>
                  )}
                  {isRestricted && !isProhibited && (
                    <div className="mt-2 text-[10px] bg-orange-100 text-orange-800 rounded px-2 py-1 font-semibold">
                      Requiere coordinación / autorización previa
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
