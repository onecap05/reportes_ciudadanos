export const passwordHint = 'Entre 6 y 128 caracteres. Debe contener al menos una letra y un número.'

export function credentialError(value: string): string | null {
  if (!value) return 'Escribe una contraseña.'
  if (value.length > 256 || Array.from(value).length > 128) {
    return 'La contraseña debe tener como máximo 128 caracteres.'
  }
  return null
}

export function passwordError(value: string): string | null {
  const error = credentialError(value)
  if (error) return error
  if (Array.from(value).length < 6) return 'La contraseña debe tener al menos 6 caracteres.'
  if (!/\p{Letter}/u.test(value)) return 'La contraseña debe contener al menos una letra.'
  if (!/\p{Decimal_Number}/u.test(value)) return 'La contraseña debe contener al menos un número.'
  return null
}

export function confirmationError(password: string, confirmation: string): string | null {
  if (!confirmation) return 'Confirma la contraseña.'
  return password === confirmation ? passwordError(password) : 'Las contraseñas no coinciden.'
}
