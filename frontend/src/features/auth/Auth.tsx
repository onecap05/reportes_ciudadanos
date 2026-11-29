import { useState, type FormEvent } from 'react'
import { ArrowLeft, Lock, Mail, ShieldCheck } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useCivic } from '../../app/context'
import { paths } from '../../app/routes'
import {
  Button,
  ErrorMessage,
  errorText,
  Logo,
  MunicipalitySelect,
  ThemeButton,
} from '../../components/ui'
import { demo } from '../../services/demo/store'
import { connected } from '../../services/http'
import { ConnectedAuth } from './ConnectedAccount'
import type { Municipality } from '../../types/civic'

export function Auth({ mode }: { mode: 'login' | 'register' | 'recovery' }) {
  return connected ? <ConnectedAuth key={mode} mode={mode} /> : <DemoAuth mode={mode} />
}
function DemoAuth({ mode }: { mode: 'login' | 'register' | 'recovery' }) {
  const { setSession, toast } = useCivic()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [form, setForm] = useState({
    name: '',
    surname: '',
    email: '',
    password: '',
    remember: false,
    municipality: 'Xalapa' as Municipality,
  })
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const login = mode === 'login'
  const register = mode === 'register'
  const title = login
    ? 'Bienvenido de nuevo'
    : register
      ? 'Crea tu cuenta'
      : 'Recuperar contraseña'
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    try {
      if (!login && !register) {
        setSent(true)
        return
      }
      if (register && (!form.name.trim() || !form.surname.trim()))
        throw new Error('Escribe tu nombre y apellidos.')
      const session = demo.signIn(
        form.email,
        register
          ? {
              name: form.name.trim(),
              surname: form.surname.trim(),
              municipality: form.municipality,
            }
          : undefined,
      )
      setSession(session, form.remember)
      toast(
        register
          ? 'Perfil de demostración creado.'
          : 'Sesión de demostración iniciada.',
      )
      const returnTo = params.get('volver')
      navigate(
        returnTo === paths.report || returnTo?.startsWith('/incidentes/')
          ? returnTo
          : paths.citizen,
        { replace: true },
      )
    } catch (failure) {
      setError(errorText(failure))
    }
  }
  return (
    <div className="auth-page">
      <div className="auth-side">
        <Logo />
        <div>
          <span className="auth-icon">
            <ShieldCheck />
          </span>
          <h2>
            Una ciudad más cercana
            <br />
            empieza contigo.
          </h2>
          <p>Reporta, participa y conoce cómo mejora tu comunidad.</p>
        </div>
        <small>Municipios transparentes. Ciudadanos informados.</small>
      </div>
      <div className="auth-main">
        <div className="auth-top">
          <Link className="back-link" to={paths.landing}>
            <ArrowLeft /> Volver al inicio
          </Link>
          <ThemeButton />
        </div>
        <form className="auth-card" onSubmit={submit}>
          <div className="auth-title">
            <h1>{title}</h1>
            <p>
              {login
                ? 'Ingresa tus datos para continuar.'
                : register
                  ? 'Únete y ayuda a mejorar tu comunidad.'
                  : 'Ingresa el correo asociado a tu perfil.'}
            </p>
          </div>
          {connected ? (
            <>
              <ErrorMessage error="El servicio de identidad aún no ofrece autenticación, registro o recuperación." />
              <Link className="btn secondary" to={paths.suggestions}>
                Probar sugerencias de categorías
              </Link>
            </>
          ) : (
            <>
              <p className="demo-inline">
                {login
                  ? 'Modo demostración. Usa ana@example.test o el correo de tu perfil. Puedes escribir cualquier contraseña de 8 caracteres.'
                  : 'Modo demostración. Usa datos de prueba.'}
              </p>
              {register && (
                <div className="two-cols">
                  <label>
                    Nombre
                    <input
                      value={form.name}
                      maxLength={80}
                      required
                      autoComplete="given-name"
                      onChange={(e) =>
                        setForm({ ...form, name: e.target.value })
                      }
                      placeholder="Ana"
                    />
                  </label>
                  <label>
                    Apellidos
                    <input
                      value={form.surname}
                      maxLength={100}
                      required
                      autoComplete="family-name"
                      onChange={(e) =>
                        setForm({ ...form, surname: e.target.value })
                      }
                      placeholder="Martínez López"
                    />
                  </label>
                </div>
              )}
              <label>
                Correo electrónico
                <div className="input-icon">
                  <Mail />
                  <input
                    value={form.email}
                    onChange={(e) => {
                      setForm({ ...form, email: e.target.value })
                      setSent(false)
                    }}
                    autoComplete="email"
                    required
                    type="email"
                    maxLength={254}
                    placeholder="ana@example.test"
                  />
                </div>
              </label>
              {(login || register) && (
                <label>
                  Contraseña
                  <div className="input-icon">
                    <Lock />
                    <input
                      value={form.password}
                      onChange={(e) =>
                        setForm({ ...form, password: e.target.value })
                      }
                      required
                      aria-label="Contraseña"
                      aria-describedby={register ? 'password-help' : undefined}
                      minLength={8}
                      maxLength={128}
                      autoComplete={login ? 'current-password' : 'new-password'}
                      type="password"
                      placeholder="••••••••"
                    />
                  </div>
                  {register && (
                    <small id="password-help">Usa al menos 8 caracteres.</small>
                  )}
                </label>
              )}
              {register && (
                <label>
                  Municipio
                  <MunicipalitySelect
                    value={form.municipality}
                    onChange={(value) => {
                      if (value) setForm({ ...form, municipality: value })
                    }}
                  />
                </label>
              )}
              {login && (
                <div className="form-meta">
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={form.remember}
                      onChange={(e) =>
                        setForm({ ...form, remember: e.target.checked })
                      }
                    />{' '}
                    Recordarme
                  </label>
                  <Link to={paths.recovery}>¿Olvidaste tu contraseña?</Link>
                </div>
              )}
              <ErrorMessage error={error} />
              {sent && (
                <p className="demo-inline" role="status">
                  Solicitud simulada. Puedes volver a iniciar sesión con tu
                  correo de demostración.
                </p>
              )}
              <Button type="submit" disabled={sent}>
                {login
                  ? 'Iniciar sesión'
                  : register
                    ? 'Crear cuenta'
                    : 'Solicitar recuperación'}
              </Button>
              <p className="auth-switch">
                {login
                  ? '¿Aún no tienes cuenta?'
                  : register
                    ? '¿Ya tienes una cuenta?'
                    : ''}{' '}
                <Link to={login ? paths.register : paths.login}>
                  {login ? 'Regístrate' : 'Inicia sesión'}
                </Link>
              </p>
            </>
          )}
        </form>
      </div>
    </div>
  )
}
