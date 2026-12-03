import { useState } from 'react'
import { ArrowLeft, FileText, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { paths } from '../../app/routes'
import { Button, Empty, ThemeButton } from '../../components/ui'
import type { Category } from '../../types/civic'
import { CategoryFields } from './CategoryFields'

const steps = ['Descripción', 'Ubicación', 'Evidencia', 'Contacto', 'Revisión']

export function ReportWizard({ preview = false }: { preview?: boolean }) {
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState<Category | ''>('')
  const back = preview ? paths.landing : paths.citizen
  return (
    <div className="wizard-page">
      <div className="wizard-header">
        <Link to={back} aria-label="Volver"><ArrowLeft /></Link>
        <div><h1>{preview ? 'Sugerencias de categorías' : 'Crear reporte'}</h1><p>Descripción y categoría</p></div>
        {preview ? <ThemeButton /> : <Link to={back} aria-label="Cerrar reporte"><X /></Link>}
      </div>
      {!preview && <div className="progress">{steps.map((step, index) => (
        <div className={index === 0 ? 'active' : ''} aria-current={index === 0 ? 'step' : undefined} key={step}>
          <span>{index + 1}</span><small>{step}</small>
        </div>
      ))}</div>}
      <div className="wizard-body">
        <div className="form-section">
          <div className="section-icon"><FileText /></div>
          <h2>¿Qué está pasando?</h2>
          <p>Describe el problema para consultar las categorías disponibles.</p>
          <CategoryFields description={description} category={category} onDescription={setDescription} onCategory={setCategory} />
          <Empty>La ubicación del reporte, la carga de evidencia y el envío estarán disponibles próximamente.</Empty>
          {!preview && <Button disabled>Continuar</Button>}
        </div>
      </div>
    </div>
  )
}
