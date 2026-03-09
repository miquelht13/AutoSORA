/**
 * src/App.jsx
 * ────────────
 * Componente raíz: layout de 3 columnas
 *   [Formulario SORA] | [Mapa Leaflet] | [Resultados ENAIRE]
 * con barra superior de estado y botón de generación de informe.
 */

import { useState, useCallback, useRef } from 'react'
import { Toaster, toast } from 'react-hot-toast'
import {
  FileText, Plane, Map, BarChart2, Loader2,
  ChevronRight, AlertTriangle, Download, RefreshCw,
} from 'lucide-react'

import SoraForm         from './components/SoraForm'
import MapView          from './components/MapView'
import AirspaceResults  from './components/AirspaceResults'
import { generateReport } from './api/client'

// ─── Pestañas del panel izquierdo (móvil) ────────────────────────────────────
const TABS = [
  { id: 'form',    label: 'Formulario', icon: FileText },
  { id: 'map',     label: 'Mapa',       icon: Map },
  { id: 'results', label: 'Análisis',   icon: BarChart2 },
]

export default function App() {
  const [soraData,       setSoraData]       = useState({})
  const [analysisResult, setAnalysisResult] = useState(null)
  const [generating,     setGenerating]     = useState(false)
  const [activeTab,      setActiveTab]      = useState('form')
  const [bufferM,        setBufferM]        = useState(100)

  // Referencia al resultado más reciente (para el handler del mapa)
  const resultRef = useRef(null)
  resultRef.current = analysisResult

  // ── Callback del mapa cuando finaliza el análisis ────────────────────────
  const handleAnalysisComplete = useCallback((result) => {
    setAnalysisResult(result)

    if (result?.loading) {
      toast.loading('Consultando ENAIRE…', { id: 'enaire' })
      return
    }
    toast.dismiss('enaire')

    if (result?.error) {
      toast.error(`Error ENAIRE: ${result.error}`)
      return
    }

    if (result) {
      const n = result.analysis?.total_intersecting || 0
      if (n > 0) {
        toast.custom((t) => (
          <div className={`${t.visible ? 'animate-enter' : 'animate-leave'} 
            flex items-center gap-3 bg-orange-50 border border-orange text-navy 
            rounded-xl px-4 py-3 shadow-lg text-sm max-w-sm`}>
            <AlertTriangle size={18} className="text-orange shrink-0" />
            <span><b>{n} espacio{n > 1 ? 's' : ''} aéreo{n > 1 ? 's' : ''}</b> intersecta{n === 1 ? '' : 'n'} con tu área</span>
          </div>
        ))
      } else {
        toast.success('Sin intersecciones con espacios aéreos significativos')
      }

      // Si hay ARC detectado, auto-rellenar en el formulario
      const arc = result.analysis?.arc_initial
      if (arc) {
        setSoraData(prev => ({
          ...prev,
          arc_initial: arc.split(' ')[0],  // Solo "ARC-a", "ARC-b", etc.
        }))
      }

      // Cambiar a pestaña de resultados en móvil
      setActiveTab('results')
    }
  }, [])

  // ── Generación del informe Word ──────────────────────────────────────────
  const handleGenerateReport = async () => {
    if (!soraData.operation_name) {
      toast.error('Introduce el nombre de la operación antes de generar el informe')
      return
    }

    setGenerating(true)
    const toastId = toast.loading('Generando informe SORA 2.5…')

    try {
      const currentResult = resultRef.current
      const payload = {
        sora_data:       {
          ...soraData,
          grc_residual: soraData.grc_residual || '',
          arc_residual: soraData.arc_residual || soraData.arc_initial || '',
        },
        analysis_result: currentResult?.analysis || {},
        airspaces:       currentResult?.intersecting_airspaces || [],
        operator_info:   {
          company:          soraData.company          || '',
          contact:          soraData.contact          || '',
          operator_number:  soraData.operator_number  || '',
          rpas_responsible: soraData.rpas_responsible || '',
          ops_manager:      soraData.ops_manager      || '',
        },
      }

      const filename = await generateReport(payload)
      toast.success(`Informe generado: ${filename}`, { id: toastId, duration: 4000 })

    } catch (err) {
      toast.error(`Error: ${err.message}`, { id: toastId })
    } finally {
      setGenerating(false)
    }
  }

  // ─── Status bar ────────────────────────────────────────────────────────────
  const hasArea   = Boolean(analysisResult && !analysisResult.loading && !analysisResult.error)
  const arcValue  = analysisResult?.analysis?.arc_initial || soraData.arc_initial || '—'
  const intersN   = analysisResult?.analysis?.total_intersecting ?? '—'
  const areaKm2   = analysisResult?.analysis?.operation_area_km2?.toFixed(3) ?? '—'

  return (
    <div className="min-h-screen flex flex-col bg-gray-100">
      <Toaster position="top-right" />

      {/* ── HEADER ── */}
      <header className="bg-navy text-white px-6 py-3 flex items-center justify-between shadow-lg z-50">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-sky rounded-lg flex items-center justify-center">
            <Plane size={18} className="text-white" />
          </div>
          <div>
            <div className="font-bold text-sm tracking-wide" style={{ fontFamily: 'Syne, sans-serif' }}>
              SORA 2.5 TOOL
            </div>
            <div className="text-[10px] text-blue-300 tracking-widest uppercase">
              Estudio de Riesgo Específico · ENAIRE
            </div>
          </div>
        </div>

        {/* Status pills */}
        <div className="hidden md:flex items-center gap-3 text-xs">
          <StatusPill label="Área" value={`${areaKm2} km²`} active={hasArea} />
          <ChevronRight size={12} className="text-blue-400" />
          <StatusPill label="Intersecciones" value={intersN} active={hasArea} alert={intersN > 0} />
          <ChevronRight size={12} className="text-blue-400" />
          <StatusPill label="ARC" value={arcValue} active={hasArea} />
        </div>

        {/* Buffer input + generate button */}
        <div className="flex items-center gap-3">
          <label className="hidden md:flex items-center gap-1.5 text-xs text-blue-200">
            Buffer ruta (m):
            <input
              type="number" value={bufferM} min={0} max={2000} step={50}
              onChange={(e) => setBufferM(Number(e.target.value))}
              className="w-16 bg-white/10 border border-white/20 rounded px-2 py-0.5 text-white text-xs text-center"
            />
          </label>
          <button
            onClick={handleGenerateReport}
            disabled={generating}
            className="flex items-center gap-2 bg-orange hover:bg-orange/90 disabled:opacity-50 
              text-white text-sm font-semibold px-4 py-2 rounded-lg transition-all shadow-md"
          >
            {generating
              ? <><Loader2 size={14} className="animate-spin" /> Generando…</>
              : <><Download size={14} /> Generar Informe</>
            }
          </button>
        </div>
      </header>

      {/* ── MOBILE TABS ── */}
      <div className="md:hidden flex border-b border-gray-200 bg-white">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button key={id} onClick={() => setActiveTab(id)}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold transition-colors
              ${activeTab === id ? 'text-sky border-b-2 border-sky' : 'text-slate'}`}
          >
            <Icon size={14} />{label}
          </button>
        ))}
      </div>

      {/* ── MAIN LAYOUT ── */}
      <main className="flex-1 flex overflow-hidden">

        {/* ── Columna izquierda: Formulario SORA ── */}
        <div className={`
          md:w-[360px] md:flex-shrink-0 md:border-r border-gray-200 bg-gray-50 overflow-y-auto
          ${activeTab === 'form' ? 'flex' : 'hidden md:flex'} flex-col
        `}>
          <div className="p-4 flex-1 overflow-y-auto">
            <SoraForm onDataChange={setSoraData} initialData={soraData} />
          </div>
        </div>

        {/* ── Columna central: Mapa ── */}
        <div className={`
          flex-1 relative min-h-0
          ${activeTab === 'map' ? 'flex' : 'hidden md:flex'} flex-col
        `}>
          <MapView
            onAnalysisComplete={handleAnalysisComplete}
            bufferM={bufferM}
          />
        </div>

        {/* ── Columna derecha: Resultados ENAIRE ── */}
        <div className={`
          md:w-[340px] md:flex-shrink-0 md:border-l border-gray-200 bg-white overflow-y-auto
          ${activeTab === 'results' ? 'flex' : 'hidden md:flex'} flex-col
        `}>
          <div className="px-4 py-3 border-b border-gray-100 bg-navy/5">
            <h2 className="text-xs font-bold text-navy uppercase tracking-widest flex items-center gap-2">
              <BarChart2 size={14} /> Análisis ENAIRE
            </h2>
          </div>
          <div className="flex-1 overflow-y-auto p-4">
            <AirspaceResults result={analysisResult} />
          </div>
        </div>
      </main>

      {/* ── FOOTER ── */}
      <footer className="bg-navy/90 text-blue-300 text-[10px] text-center py-1.5 tracking-wide">
        SORA 2.5 Tool · Datos aeronáuticos oficiales ENAIRE · Solo para uso operativo interno
      </footer>
    </div>
  )
}

// ─── Subcomponente StatusPill ──────────────────────────────────────────────────
function StatusPill({ label, value, active, alert }) {
  return (
    <div className={`flex items-center gap-1.5 rounded-full px-3 py-1 border transition-all
      ${active
        ? alert
          ? 'bg-orange/20 border-orange text-orange'
          : 'bg-sky/20 border-sky/50 text-blue-200'
        : 'bg-white/5 border-white/10 text-blue-400'
      }`}
    >
      <span className="text-[10px] opacity-70">{label}:</span>
      <span className="font-mono font-bold text-xs">{value}</span>
    </div>
  )
}
