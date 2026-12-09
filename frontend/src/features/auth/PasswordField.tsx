import { useId, useState } from 'react'
import { Check, CircleAlert, Eye, EyeOff } from 'lucide-react'
import { confirmationError, credentialError, passwordError, passwordHint } from './passwordPolicy'

type PasswordFieldProps = {
  label: string
  name: string
  value: string
  onChange: (value: string) => void
  autoComplete: 'current-password' | 'new-password'
  error?: string | null
  hint?: string
  success?: string
  revealErrors?: boolean
}

export function PasswordField({ label, name, value, onChange, autoComplete, error, hint, success, revealErrors }: PasswordFieldProps) {
  const id = useId()
  const [visible, setVisible] = useState(false)
  const [touched, setTouched] = useState(false)
  const showFeedback = revealErrors || touched || value.length > 0
  const issue = error === undefined ? credentialError(value) : error
  const invalid = showFeedback && Boolean(issue)
  const valid = showFeedback && error === null
  const feedback = invalid ? issue : valid ? success : undefined
  const describedBy = [hint && `${id}-hint`, feedback && `${id}-feedback`].filter(Boolean).join(' ')
  const Indicator = invalid ? CircleAlert : Check

  return (
    <div className="password-field" data-state={invalid ? 'invalid' : valid ? 'valid' : undefined}>
      <label id={`${id}-label`} htmlFor={id}>{label}</label>
      <div className="password-input">
        <input
          id={id}
          name={name}
          type={visible ? 'text' : 'password'}
          required
          autoComplete={autoComplete}
          autoCapitalize="none"
          spellCheck={false}
          value={value}
          aria-describedby={describedBy || undefined}
          aria-invalid={invalid || undefined}
          onChange={(event) => {
            setTouched(true)
            onChange(event.target.value)
          }}
          onBlur={() => setTouched(true)}
        />
        <button
          className="password-toggle"
          type="button"
          aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
          aria-controls={id}
          aria-describedby={`${id}-label`}
          onClick={() => setVisible((value) => !value)}
        >
          {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
      </div>
      {hint && <small className="password-hint" id={`${id}-hint`}>{hint}</small>}
      <div className="password-feedback" id={`${id}-feedback`} aria-live="polite" aria-atomic="true">
        {feedback && <><Indicator size={14} aria-hidden="true" /> <span>{feedback}</span></>}
      </div>
    </div>
  )
}

export function NewPasswordFields({ password, confirmation, onPassword, onConfirmation, label = 'Nueva contraseña', revealErrors, passwordIssue }: {
  password: string
  confirmation: string
  onPassword: (value: string) => void
  onConfirmation: (value: string) => void
  label?: string
  revealErrors?: boolean
  passwordIssue?: string
}) {
  return <>
    <PasswordField
      label={label}
      name="newPassword"
      autoComplete="new-password"
      value={password}
      onChange={onPassword}
      hint={passwordHint}
      error={passwordIssue ?? passwordError(password)}
      success="Contraseña válida."
      revealErrors={revealErrors}
    />
    <PasswordField
      label="Confirmar contraseña"
      name="confirmPassword"
      autoComplete="new-password"
      value={confirmation}
      onChange={onConfirmation}
      error={confirmationError(password, confirmation)}
      success="Las contraseñas coinciden."
      revealErrors={revealErrors}
    />
  </>
}
