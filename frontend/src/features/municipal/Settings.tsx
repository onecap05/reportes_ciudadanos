import { Navigate } from 'react-router-dom'
import { paths } from '../../app/routes'

export function Settings() {
  return <Navigate to={paths.municipalProfile} replace />
}
