import { useState } from 'react'
import { Check, Users } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useCivic } from '../../app/context'
import { paths } from '../../app/routes'
import { Button, ErrorMessage, errorText } from '../../components/ui'
import { demo } from '../../services/demo/store'
import type { Incident } from '../../types/civic'

export function ConfirmButton({
  incident,
  count = false,
}: {
  incident: Incident
  count?: boolean
}) {
  const { session, toast } = useCivic()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const confirmed = !!session && incident.confirmedBy.includes(session.id)
  if (
    ['Resuelto', 'Rechazado', 'Duplicado'].includes(incident.status) ||
    (session && session.role !== 'citizen')
  )
    return null
  return (
    <div className="confirm-action">
      <Button
        variant={confirmed ? 'success' : 'secondary'}
        icon={confirmed ? Check : Users}
        disabled={confirmed}
        onClick={() => {
          if (!session) {
            navigate(
              `${paths.login}?volver=${encodeURIComponent(paths.incident(incident.folio))}`,
            )
            return
          }
          try {
            demo.confirm(incident.folio, session.id)
            toast('Confirmación registrada.')
          } catch (failure) {
            setError(errorText(failure))
          }
        }}
      >
        {confirmed ? 'Ya lo confirmaste' : 'Confirmar que existe'}
        {count && ` · ${incident.confirms}`}
      </Button>
      <ErrorMessage error={error} />
    </div>
  )
}
