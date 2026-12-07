import { ApiConnectionError, ApiError } from '../../services/apiErrors'

export type AuthMode = 'login' | 'register' | 'recovery' | 'verify' | 'reset'
export type AuthOperation = AuthMode | 'resend' | 'profile' | 'password' | 'logout'
export type AccountField = 'email' | 'name' | 'surname' | 'code' | 'password' | 'newPassword' | 'confirmPassword' | 'currentPassword'

export const recoveryAccepted = 'Si existe una cuenta asociada a este correo, recibirás las instrucciones.'

export function emailIssue(value: string) {
  const email = value.trim()
  if (!email) return 'Escribe tu correo electrónico.'
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return 'Introduce un correo electrónico válido.'
  return ''
}

export function nameIssue(field: 'name' | 'surname', value: string) {
  const limit = field === 'name' ? 100 : 150
  if (!value.trim()) return field === 'name' ? 'Escribe tu nombre.' : 'Escribe tus apellidos.'
  if (value.trim().length > limit) return `Usa como máximo ${limit} caracteres.`
  return ''
}

export function codeIssue(value: string) {
  if (!value) return 'Escribe el código de seis dígitos.'
  return /^[0-9]{6}$/.test(value) ? '' : 'El código debe tener seis dígitos.'
}

export function accountError(error: unknown, operation: AuthOperation) {
  if (error instanceof ApiConnectionError || (error instanceof ApiError && error.status >= 500))
    return 'No pudimos conectarnos con el servicio. Intenta nuevamente.'
  if (error instanceof ApiError) {
    if (error.status === 429) return 'Has realizado demasiados intentos. Inténtalo más tarde.'
    if (operation === 'login' && error.status === 401)
      return 'Correo o contraseña incorrectos.'
    if (operation === 'login' && error.status === 403)
      return 'No pudimos iniciar sesión desde esta página. Vuelve a cargar UrbanGo e intenta nuevamente.'
    if (error.status === 401) return 'Tu sesión ha expirado. Inicia sesión nuevamente.'
    if (error.status === 400) {
      if (error.fields.includes('newPassword') || error.fields.includes('password'))
        return 'La contraseña debe cumplir los requisitos indicados.'
      if (operation === 'verify') return 'El código es incorrecto o ha expirado. Solicita uno nuevo.'
      if (operation === 'reset') return 'Revisa el código y usa una contraseña distinta de la anterior. Si el código expiró, solicita uno nuevo.'
      if (operation === 'password') return 'Revisa la contraseña actual y elige una nueva que sea diferente.'
      if (operation === 'register' || operation === 'profile') return 'Revisa los datos del formulario e intenta nuevamente.'
    }
  }
  return 'No se pudo completar la solicitud. Intenta nuevamente.'
}
