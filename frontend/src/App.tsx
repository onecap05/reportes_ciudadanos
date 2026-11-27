import { useEffect, useState } from 'react';

type Suggestion = { code: string; name: string; score: number; matchedTerms: string[] };
type ServiceStatus = { name: string; path: string; state: string };

const initialServices: ServiceStatus[] = [
  { name: 'Identity', path: '/api/identity/health', state: 'comprobando' },
  { name: 'Incident', path: '/api/incidents/health', state: 'comprobando' },
  { name: 'Geospatial', path: '/api/geo/health', state: 'comprobando' },
  { name: 'Community', path: '/api/community/health', state: 'comprobando' },
  { name: 'Notification', path: '/api/notifications/health', state: 'comprobando' },
];

export default function App() {
  const [services, setServices] = useState(initialServices);
  const [description, setDescription] = useState('Se fue la luz en toda la colonia desde anoche');
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    void Promise.all(initialServices.map(async service => {
      try {
        const response = await fetch(service.path);
        return { ...service, state: response.ok ? 'activo' : 'sin respuesta' };
      } catch {
        return { ...service, state: 'sin respuesta' };
      }
    })).then(results => { if (alive) setServices(results); });
    return () => { alive = false; };
  }, []);

  async function suggest() {
    setError('');
    setSelected('');
    try {
      const response = await fetch(`/api/incidents/categories/suggestions?text=${encodeURIComponent(description)}`);
      if (!response.ok) throw new Error('No se pudo consultar el servicio de incidentes.');
      const data: { suggestions: Suggestion[] } = await response.json();
      setSuggestions(data.suggestions);
    } catch {
      setSuggestions([]);
      setError('No se pudo conectar con Incident Service. Comprueba Docker y el Gateway.');
    }
  }

  return (
    <main className="page">
      <header className="topbar"><span className="brandmark">B</span><span className="brand">baches<span className="brand-dot">.</span></span><span className="tag">ARQUITECTURA · BASE INICIAL</span></header>
      <section className="hero">
        <p className="eyebrow">MAPEO CÍVICO, CONSTRUIDO EN SERVICIOS</p>
        <h1>Los problemas de la ciudad<br /><em>no deberían pasar desapercibidos.</em></h1>
        <p className="intro">Esta es la base técnica del proyecto: servicios independientes, eventos y análisis geográfico. Todavía no es el portal ciudadano terminado.</p>
      </section>
      <section className="section">
        <div className="section-head"><h2>Estado de los servicios</h2><span>Respuesta real de la API</span></div>
        <div className="service-grid">{services.map(service => <div className="service-card" key={service.name}><div className="service-name">{service.name}</div><div className={`status ${service.state === 'activo' ? 'online' : 'offline'}`}><span className="status-dot" />{service.state}</div></div>)}</div>
      </section>
      <section className="section demo">
        <div className="section-head"><h2>Primer caso de uso técnico</h2><span>Incident Service · Categorías</span></div>
        <p className="muted">Escribe cómo describirías un problema urbano. El sistema sugiere categorías usando términos y sinónimos; la decisión final será siempre del ciudadano.</p>
        <label htmlFor="description">Descripción del problema</label>
        <textarea id="description" value={description} onChange={e => setDescription(e.target.value)} rows={3} maxLength={1500} />
        <button onClick={() => void suggest()} disabled={!description.trim()}>Buscar categorías sugeridas <span>↗</span></button>
        {error && <p className="error">{error}</p>}
        {suggestions.length > 0 && <div className="suggestions">{suggestions.map(item => <button type="button" className={`suggestion ${selected===item.code ? 'chosen' : ''}`} onClick={()=>setSelected(item.code)} key={item.code}><span><strong>{item.name}</strong><small>Coincidencias: {item.matchedTerms.join(', ')}</small></span><span>{selected === item.code ? 'Seleccionada ✓' : 'Elegir'}</span></button>)}</div>}
        {selected && <p className="selected">Categoría elegida: {suggestions.find(item => item.code === selected)?.name}. No se ha creado ningún reporte.</p>}
      </section>
      <footer>BASE DE DESARROLLO · .NET 10 · REACT · POSTGIS · RABBITMQ · DOCKER</footer>
    </main>
  );
}
