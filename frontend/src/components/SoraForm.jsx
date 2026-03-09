/**
 * src/components/SoraForm.jsx
 * ────────────────────────────
 * Formulario completo SORA 2.5 dividido en secciones:
 *   1. Operador / Info general
 *   2. ConOps (Concept of Operations)
 *   3. UAS Characteristics
 *   4. Ground Risk (GRC)
 *   5. Air Risk (ARC) + SAIL
 */

import { useState } from 'react'
import { ChevronDown, ChevronRight, Info, Plane, Shield, Wind, User } from 'lucide-react'

// ─── helpers ──────────────────────────────────────────────────────────────────
const Section = ({ icon: Icon, title, children, defaultOpen = true }) => {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="mb-4 rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-5 py-3.5 bg-navy text-white hover:bg-sky transition-colors"
      >
        <span className="flex items-center gap-2.5 font-semibold tracking-wide text-sm">
          {Icon && <Icon size={16} />}
          {title}
        </span>
        {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
      </button>
      {open && <div className="p-5 grid grid-cols-2 gap-4">{children}</div>}
    </div>
  )
}

const Field = ({ label, name, type = 'text', options, required, hint, value, onChange, span = 1 }) => (
  <div className={span === 2 ? 'col-span-2' : ''}>
    <label className="block text-xs font-semibold text-navy mb-1">
      {label} {required && <span className="text-orange">*</span>}
    </label>
    {type === 'select' ? (
      <select
        name={name}
        value={value}
        onChange={onChange}
        required={required}
        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky focus:border-transparent bg-white"
      >
        <option value="">— Seleccionar —</option>
        {options.map((o) => (
          <option key={o.value || o} value={o.value || o}>
            {o.label || o}
          </option>
        ))}
      </select>
    ) : type === 'textarea' ? (
      <textarea
        name={name}
        value={value}
        onChange={onChange}
        rows={3}
        required={required}
        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky resize-none"
      />
    ) : (
      <input
        type={type}
        name={name}
        value={value}
        onChange={onChange}
        required={required}
        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky"
      />
    )}
    {hint && <p className="text-xs text-slate mt-1 flex items-start gap-1"><Info size={11} className="mt-0.5 shrink-0" />{hint}</p>}
  </div>
)

// ─── GRC table values ─────────────────────────────────────────────────────────
const GRC_TABLE = {
  // [entorno][densidad] → GRC intrínseco
  'Urbano': { 'Alta': 8, 'Media': 7, 'Baja': 6 },
  'Suburbano': { 'Alta': 7, 'Media': 6, 'Baja': 5 },
  'Rural': { 'Alta': 5, 'Media': 4, 'Baja': 3 },
  'Controlado': { 'Alta': 4, 'Media': 3, 'Baja': 2 },
  'Sin población': { 'Alta': 2, 'Media': 2, 'Baja': 1 },
}

const M_REDUCTION = {
  'Bajo': 0, 'Medio': -1, 'Alto': -2
}

// ─── Main component ───────────────────────────────────────────────────────────
export default function SoraForm({ onDataChange, initialData = {} }) {
  const [form, setForm] = useState({
    // Operator
    company: '', contact: '', operator_number: '', rpas_responsible: '', ops_manager: '',
    // ConOps
    operation_name: '', easa_category: 'Specific', operation_type: '', description: '',
    operation_area_description: '', max_altitude_agl: '', operational_volume: '',
    contingency_buffer: '50', vlos_bvlos: 'VLOS', max_uas_number: '1',
    operational_period: '', weather_conditions: 'VMC', airspace_type: '',
    // UAS
    uas_model: '', mtom: '', characteristic_dimension: '', cruise_speed: '',
    max_speed: '', kinetic_energy: '', propulsion_type: '', endurance: '',
    c2_link: '', gnss: '',
    // GRC
    environment: '', population_density: '', m1_mitigation: 'No aplica',
    m1_details: '', m2_mitigation: 'No aplica', m2_details: '',
    // ARC
    arc_initial: '', tmpr: '', daa_system: 'No aplica', arc_residual: '',
    sail: '',
    // Conclusions
    conclusions: '',
    ...initialData,
  })

  const [autoGRC, setAutoGRC] = useState(null)
  const [autoSAIL, setAutoSAIL] = useState(null)

  const update = (e) => {
    const { name, value } = e.target
    const next = { ...form, [name]: value }

    // Auto-calcular GRC intrínseco
    if ((name === 'environment' || name === 'population_density') && next.environment && next.population_density) {
      const grc = GRC_TABLE[next.environment]?.[next.population_density]
      if (grc) {
        setAutoGRC(grc)
        next.grc_intrinsic = `GRC ${grc}`
      }
    }

    // Auto-calcular GRC residual
    if (autoGRC && (name.startsWith('m1') || name.startsWith('m2'))) {
      const m1Red = M_REDUCTION[next.m1_mitigation] || 0
      const m2Red = M_REDUCTION[next.m2_mitigation] || 0
      const residual = Math.max(1, autoGRC + m1Red + m2Red)
      next.grc_residual = String(residual)
    }

    setForm(next)
    onDataChange?.(next)
  }

  // Compute current GRC residual display
  const grcIntrinsic = autoGRC || parseInt(form.grc_intrinsic?.replace('GRC ', '') || 0)
  const m1Red = M_REDUCTION[form.m1_mitigation] || 0
  const m2Red = M_REDUCTION[form.m2_mitigation] || 0
  const grcResidual = grcIntrinsic ? Math.max(1, grcIntrinsic + m1Red + m2Red) : null

  return (
    <form className="h-full overflow-y-auto pr-1" onSubmit={(e) => e.preventDefault()}>

      {/* ── 1. Operador ── */}
      <Section icon={User} title="1. Datos del Operador" defaultOpen={true}>
        <Field label="Empresa / Operador" name="company" value={form.company} onChange={update} required />
        <Field label="Nº Operador RPAS" name="operator_number" value={form.operator_number} onChange={update} hint="Nº registro AESA" />
        <Field label="Responsable RPAS" name="contact" value={form.contact} onChange={update} />
        <Field label="Jefe de Operaciones" name="ops_manager" value={form.ops_manager} onChange={update} />
      </Section>

      {/* ── 2. ConOps ── */}
      <Section icon={Plane} title="2. Concepto de Operaciones (ConOps)" defaultOpen={true}>
        <Field label="Nombre de la operación" name="operation_name" value={form.operation_name} onChange={update} required span={2} />
        <Field label="Categoría EASA" name="easa_category" type="select" value={form.easa_category} onChange={update}
          options={['Open', 'Specific', 'Certified']} />
        <Field label="Tipo de operación" name="operation_type" type="select" value={form.operation_type} onChange={update}
          options={['Inspección de infraestructuras', 'Cartografía/Topografía', 'Vigilancia / Seguridad', 'Transporte de mercancías',
            'Medioambiental / Forestal', 'Cinematográfica / Audiovisual', 'Científica / I+D', 'Emergencias / SAR', 'Otra']} required />
        <Field label="Descripción" name="description" type="textarea" value={form.description} onChange={update} span={2} />
        <Field label="Descripción del área" name="operation_area_description" value={form.operation_area_description} onChange={update} span={2}
          hint="Municipio, coordenadas de referencia, entorno..." />
        <Field label="Altura máx. AGL (m)" name="max_altitude_agl" type="number" value={form.max_altitude_agl} onChange={update} required />
        <Field label="Volumen operacional (m)" name="operational_volume" type="number" value={form.operational_volume} onChange={update}
          hint="Buffer vertical sobre altura máx." />
        <Field label="Buffer contingencia (m)" name="contingency_buffer" type="number" value={form.contingency_buffer} onChange={update} />
        <Field label="VLOS / BVLOS" name="vlos_bvlos" type="select" value={form.vlos_bvlos} onChange={update}
          options={['VLOS', 'BVLOS', 'EVLOS']} />
        <Field label="Nº máx. UAS simultáneos" name="max_uas_number" type="number" value={form.max_uas_number} onChange={update} />
        <Field label="Periodo operacional" name="operational_period" value={form.operational_period} onChange={update}
          hint="Ej: Diurno, diario 08:00-20:00 LT" />
        <Field label="Condición meteorológica" name="weather_conditions" type="select" value={form.weather_conditions} onChange={update}
          options={['VMC', 'VMC-Night', 'IMC', 'Sin restricción']} />
        <Field label="Tipo de espacio aéreo" name="airspace_type" type="select" value={form.airspace_type} onChange={update}
          options={['G (no controlado)', 'E', 'D', 'C', 'B', 'A (controlado)', 'CTR', 'TMA', 'Zona UAS']}
          hint="Clase ICAO predominante en el área" />
      </Section>

      {/* ── 3. UAS ── */}
      <Section icon={Wind} title="3. Características del UAS">
        <Field label="Fabricante / Modelo" name="uas_model" value={form.uas_model} onChange={update} required />
        <Field label="MTOM (kg)" name="mtom" type="number" value={form.mtom} onChange={update} required
          hint="Masa máxima de despegue" />
        <Field label="Dimensión característica (m)" name="characteristic_dimension" type="number" value={form.characteristic_dimension} onChange={update}
          hint="Dimensión mayor del UAS (wingspan / diámetro rotor)" />
        <Field label="Velocidad crucero (m/s)" name="cruise_speed" type="number" value={form.cruise_speed} onChange={update} />
        <Field label="Velocidad máxima (m/s)" name="max_speed" type="number" value={form.max_speed} onChange={update} />
        <Field label="Energía cinética (J)" name="kinetic_energy" type="number" value={form.kinetic_energy} onChange={update}
          hint="Ek = ½·m·v² en impacto" />
        <Field label="Tipo de propulsión" name="propulsion_type" type="select" value={form.propulsion_type} onChange={update}
          options={['Eléctrica', 'Motor de combustión', 'Híbrida', 'Hidrógeno']} />
        <Field label="Autonomía (min)" name="endurance" type="number" value={form.endurance} onChange={update} />
        <Field label="Enlace C2" name="c2_link" type="select" value={form.c2_link} onChange={update}
          options={['Radio (frecuencia libre)', 'Radio (frecuencia licenciada)', '4G/LTE', '5G', 'Satélite', 'Varios']} />
        <Field label="Sistema GNSS" name="gnss" type="select" value={form.gnss} onChange={update}
          options={['GPS', 'GPS+GLONASS', 'GPS+Galileo', 'GPS+GLONASS+Galileo', 'No dispone']} />
      </Section>

      {/* ── 4. GRC ── */}
      <Section icon={Shield} title="4. Riesgo en Tierra (GRC)">
        <div className="col-span-2 bg-blue-50 border border-blue-200 rounded-lg p-3 text-xs text-sky mb-2">
          <Info size={12} className="inline mr-1" />
          El GRC intrínseco se calcula automáticamente según la Tabla C.3.1 de SORA 2.5
        </div>
        <Field label="Entorno de operación" name="environment" type="select" value={form.environment} onChange={update} required
          options={['Urbano', 'Suburbano', 'Rural', 'Controlado', 'Sin población']} />
        <Field label="Densidad poblacional" name="population_density" type="select" value={form.population_density} onChange={update} required
          options={['Alta', 'Media', 'Baja']} />

        {/* GRC Auto display */}
        {grcIntrinsic > 0 && (
          <div className="col-span-2 flex gap-4">
            <div className="flex-1 bg-navy text-white rounded-lg p-3 text-center">
              <div className="text-xs opacity-70 mb-0.5">GRC Intrínseco</div>
              <div className="text-2xl font-bold font-mono">{grcIntrinsic}</div>
            </div>
            <div className="flex-1 bg-orange text-white rounded-lg p-3 text-center">
              <div className="text-xs opacity-80 mb-0.5">GRC Residual</div>
              <div className="text-2xl font-bold font-mono">{grcResidual || '–'}</div>
            </div>
          </div>
        )}

        <Field label="Mitigación M1 (control acceso)" name="m1_mitigation" type="select" value={form.m1_mitigation} onChange={update}
          options={['No aplica', 'Bajo', 'Medio', 'Alto']}
          hint="Restricción de acceso al área de operación (§E.1)" />
        <Field label="Mitigación M2 (alarma/aviso)" name="m2_mitigation" type="select" value={form.m2_mitigation} onChange={update}
          options={['No aplica', 'Bajo', 'Medio', 'Alto']}
          hint="Sistema de aviso a personas en la zona (§E.2)" />
        <Field label="Detalle M1" name="m1_details" type="textarea" value={form.m1_details} onChange={update} span={2} />
        <Field label="Detalle M2" name="m2_details" type="textarea" value={form.m2_details} onChange={update} span={2} />
      </Section>

      {/* ── 5. ARC + SAIL ── */}
      <Section icon={Info} title="5. Riesgo Aéreo (ARC) y SAIL">
        <div className="col-span-2 bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-800 mb-2">
          <Info size={12} className="inline mr-1" />
          El ARC inicial se determina automáticamente por el análisis del mapa con ENAIRE.
          Puedes sobrescribirlo manualmente si dispones de información adicional.
        </div>
        <Field label="ARC inicial (análisis ENAIRE)" name="arc_initial" type="select" value={form.arc_initial} onChange={update}
          options={['ARC-a', 'ARC-b', 'ARC-c', 'ARC-d']}
          hint="Ver §C.4 SORA 2.5 – densidad de tráfico aéreo" />
        <Field label="Mitigación táctica (TMPR)" name="tmpr" type="select" value={form.tmpr} onChange={update}
          options={['No aplica', 'Bajo', 'Medio', 'Alto']}
          hint="Tactical Mitigation Performance Requirements" />
        <Field label="Sistema DAA" name="daa_system" type="select" value={form.daa_system} onChange={update}
          options={['No aplica', 'ADS-B IN', 'FLARM', 'Aviación equipada radar', 'Visual lookout', 'Otro']}
          hint="Detect And Avoid" />
        <Field label="ARC residual" name="arc_residual" type="select" value={form.arc_residual} onChange={update}
          options={['ARC-a', 'ARC-b', 'ARC-c', 'ARC-d']} />
        <Field label="SAIL resultante" name="sail" type="select" value={form.sail} onChange={update}
          options={['SAIL I', 'SAIL II', 'SAIL III', 'SAIL IV', 'SAIL V', 'SAIL VI']}
          hint="Se calcula automáticamente en el backend (Tabla SAIL §C.5)" />
        <Field label="Conclusiones adicionales" name="conclusions" type="textarea" value={form.conclusions} onChange={update} span={2} />
      </Section>
    </form>
  )
}
