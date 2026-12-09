import { useId, type InputHTMLAttributes } from 'react'
import { ErrorMessage } from '../../components/ui'

export function AccountField({ label, issue, hint, ...props }: InputHTMLAttributes<HTMLInputElement> & {
  label: string; issue?: string; hint?: string
}) {
  const id = useId()
  const describedBy = [hint && id + '-hint', issue && id + '-issue'].filter(Boolean).join(' ')
  return <div className="account-field">
    <label htmlFor={id}>{label}</label>
    <input {...props} id={id} aria-invalid={Boolean(issue) || undefined} aria-describedby={describedBy || undefined} />
    {hint && <small id={id + '-hint'}>{hint}</small>}
    {issue && <div id={id + '-issue'}><ErrorMessage error={issue} /></div>}
  </div>
}
