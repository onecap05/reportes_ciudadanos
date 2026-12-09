import { Link, useNavigate } from 'react-router-dom'
import { Building2, AlertCircle } from 'lucide-react'
import { useMunicipalScope } from '../../app/access'
import { paths } from '../../app/routes'
import { Button } from '../../components/ui'
import { logout, useAccount } from '../../services/connectedAccount'
import { useAdministrativeAction } from '../administration/PersonnelInvitations'

export function MunicipalSetup() {
  const scope = useMunicipalScope()
  const user = useAccount()
  const navigate = useNavigate()
  const action = useAdministrativeAction()
  if (scope.availability === 'active' || !scope.availability) return null
  const alternative = scope.activeOptions?.find(option => option.id !== scope.id)
  const missing = scope.availability === 'missing'
  const unknown = scope.availability === 'unknown'
  return <main className="admin-content guided-home"><section className="card system-admin-section guided-blocker">
    <Building2 size={40} aria-hidden="true"/><span className="guided-eyebrow">Antes de comenzar</span>
    <h2>{unknown ? 'Comprobando el municipio' : missing ? 'Tu cuenta aún no tiene un municipio operativo' : `Hay que habilitar ${scope.label}`}</h2>
    <p>{unknown ? 'No podemos confirmar todavía si puedes recibir reportes. Comprueba la conexión y vuelve a consultar.' : missing ? 'El municipio asignado a tu cuenta no está en el catálogo de cobertura. No es posible invitar trabajadores ni organizar reparaciones aquí.' : 'Este municipio está deshabilitado. La administración general debe habilitarlo antes de recibir reportes o invitar personal.'}</p>
    <div className="guided-next"><AlertCircle size={22} aria-hidden="true"/><div><strong>Tu siguiente paso</strong><p>{alternative ? `Cambia a ${alternative.label}, que ya está habilitado.` : unknown ? 'Actualiza el estado. Si no carga, comunícate con el responsable técnico.' : user?.systemAdmin ? 'Abre Administración general, elige un municipio y sigue los pasos de habilitación e invitación.' : 'Entra con una cuenta de administración general o pide al responsable que habilite un municipio real y te invite como encargado. Después abre el enlace del correo.'}</p></div></div>
    <div className="button-row">{alternative ? <Button onClick={() => scope.select(alternative.id)}>Abrir {alternative.label}</Button> : !unknown && (user?.systemAdmin ? <Link className="btn primary" to={paths.admin + (missing ? '' : '?municipio=' + encodeURIComponent(scope.id))}>Preparar municipio</Link> : <Button disabled={action.busy} onClick={() => void action.perform(async () => {await logout();navigate(paths.login,{replace:true});return 'Sesión cerrada.'})}>Entrar con otra cuenta</Button>)}<Button variant="secondary" onClick={scope.retryCatalog}>Comprobar estado</Button></div>
    {action.feedback}<details><summary>¿Quién puede habilitar un municipio?</summary><p>Solo el administrador general. El encargado municipal administra trabajadores y reparaciones; no puede asignarse ese permiso ni habilitar la cobertura.</p></details>
  </section></main>
}
