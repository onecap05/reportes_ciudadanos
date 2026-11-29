import pothole from '../../assets/pothole-report.png'
import type {
  Crew,
  Incident,
  MunicipalSettings,
  Municipality,
  Notice,
  Order,
  Photo,
  PortalRole,
  Profile,
  Status,
  Worker,
  Zone,
} from '../../types/civic'

export const demoPhoto: Photo = {
  name: 'bache-araucarias.png',
  url: pothole,
  bytes: 3051962,
}
export const demoProfiles: Record<PortalRole, Profile> = {
  citizen: {
    name: 'Ana',
    surname: 'Martínez López',
    email: 'ana@example.test',
    municipality: 'Xalapa',
    updates: true,
  },
  municipal: {
    name: 'Roberto',
    surname: 'García',
    email: 'roberto@example.test',
    municipality: 'Xalapa',
    updates: true,
  },
  worker: {
    name: 'Carlos',
    surname: 'Hernández',
    email: 'carlos@example.test',
    municipality: 'Xalapa',
    updates: true,
  },
}
export const demoIds: Record<PortalRole, string> = {
  citizen: 'demo-citizen',
  municipal: 'demo-municipal',
  worker: 'demo-worker',
}

function sample(
  report: Omit<Incident, 'owner' | 'confirmedBy' | 'history' | 'date'>,
  day: number,
  owner = demoIds.citizen,
): Incident {
  const date = new Date(Date.UTC(2025, 5, day, 15, 42)).toISOString()
  const stages: Status[] = [
    'Pendiente',
    'En revisión',
    'Asignado',
    'En proceso',
    'Resuelto',
  ]
  return {
    ...report,
    date,
    owner,
    confirmedBy: [],
    history: stages
      .slice(0, stages.indexOf(report.status) + 1)
      .map((status, index) => ({
        status,
        at: new Date(Date.parse(date) + index * 5_400_000).toISOString(),
        note: [
          'Reporte recibido por el municipio.',
          'Revisión de ubicación y evidencia.',
          'Cuadrilla asignada.',
          'Comenzaron los trabajos de reparación.',
          'El municipio validó la evidencia.',
        ][index],
      })),
  }
}

export const demoIncidents = [
  sample(
    {
      folio: 'BAC-2025-1842',
      title: 'Bache profundo en Av. Araucarias',
      category: 'pothole',
      municipality: 'Xalapa',
      location: 'Indeco Ánimas, Xalapa',
      coordinates: [-96.89042, 19.53111],
      status: 'En proceso',
      confirms: 28,
      priority: 'Alta',
      photos: [demoPhoto],
      description:
        'Hay un bache muy profundo en la avenida, casi esquina con Paseo de las Palmas. Es peligroso para motos y vehículos pequeños, especialmente cuando llueve.',
    },
    14,
  ),
  sample(
    {
      folio: 'LUM-2025-1839',
      title: 'Luminaria sin funcionar',
      category: 'street-lighting',
      municipality: 'Xalapa',
      location: 'Centro, Xalapa',
      coordinates: [-96.92265, 19.52817],
      status: 'En revisión',
      confirms: 12,
      priority: 'Media',
      photos: [],
      description: 'La luminaria de Calle Zamora lleva varios días apagada.',
    },
    14,
  ),
  sample(
    {
      folio: 'AGU-2025-1817',
      title: 'Fuga constante en banqueta',
      category: 'water-leak',
      municipality: 'Coatepec',
      location: 'Benito Juárez, Coatepec',
      coordinates: [-96.96132, 19.45302],
      status: 'Pendiente',
      confirms: 17,
      priority: 'Alta',
      photos: [],
      description:
        'Desde la mañana sale agua de una tubería debajo de la banqueta.',
    },
    13,
  ),
  sample(
    {
      folio: 'BAS-2025-1794',
      title: 'Acumulación de basura',
      category: 'waste',
      municipality: 'Xalapa',
      location: 'Progreso, Xalapa',
      coordinates: [-96.90657, 19.55506],
      status: 'Resuelto',
      confirms: 8,
      priority: 'Baja',
      photos: [],
      description:
        'Hay bolsas de basura acumuladas junto a la parada de autobús.',
    },
    12,
  ),
  sample(
    {
      folio: 'BAC-2025-1809',
      title: 'Daño en pavimento',
      category: 'pothole',
      municipality: 'Xalapa',
      location: 'Paseo de las Palmas, Xalapa',
      coordinates: [-96.89112, 19.53201],
      status: 'Pendiente',
      confirms: 4,
      priority: 'Media',
      photos: [],
      description: 'Se formó un hoyo en el cruce con la avenida Araucarias.',
    },
    13,
    'another-citizen',
  ),
]
export const demoCrews: Crew[] = [
  {
    id: 'vial-03',
    name: 'Cuadrilla Vial 03',
    municipality: 'Xalapa',
    available: true,
  },
  {
    id: 'alumbrado-02',
    name: 'Alumbrado 02',
    municipality: 'Xalapa',
    available: true,
  },
  {
    id: 'centro-01',
    name: 'Mantenimiento Centro',
    municipality: 'Xalapa',
    available: false,
  },
  {
    id: 'agua-01',
    name: 'Agua y Saneamiento 01',
    municipality: 'Coatepec',
    available: true,
  },
]
export const demoWorkers: Worker[] = [
  {
    id: 'demo-worker',
    name: 'Carlos Hernández',
    email: 'carlos@example.test',
    crewId: 'vial-03',
    leader: true,
  },
  {
    id: 'worker-montes',
    name: 'Javier Montes',
    email: 'javier@example.test',
    crewId: 'vial-03',
    leader: false,
  },
  {
    id: 'worker-rivera',
    name: 'María Rivera',
    email: 'maria@example.test',
    crewId: 'alumbrado-02',
    leader: true,
  },
  {
    id: 'worker-ortiz',
    name: 'Elena Ortiz',
    email: 'elena@example.test',
    crewId: 'centro-01',
    leader: true,
  },
  {
    id: 'worker-luna',
    name: 'Jorge Luna',
    email: 'jorge@example.test',
    crewId: 'agua-01',
    leader: true,
  },
]
export const demoOrders: Order[] = [
  {
    id: 'OT-2025-0392',
    folio: 'BAC-2025-1842',
    crewId: 'vial-03',
    status: 'En proceso',
    scheduled: '2025-06-15T15:00:00Z',
    instructions:
      'Realizar corte, limpieza, compactación y aplicación de mezcla asfáltica. Asegurar la zona durante los trabajos.',
    notes: '',
    photos: [],
  },
  {
    id: 'OT-2025-0393',
    folio: 'BAS-2025-1794',
    crewId: 'vial-03',
    status: 'Finalizada',
    scheduled: '2025-06-12T16:00:00Z',
    instructions: 'Retirar residuos junto a la parada.',
    notes: 'Se retiraron los residuos.',
    photos: [],
  },
]
export const demoNotices: Notice[] = [
  {
    id: 'progress-initial',
    role: 'citizen',
    recipient: demoIds.citizen,
    title: 'Tu reporte cambió a En proceso',
    message: 'La Cuadrilla Vial 03 comenzó los trabajos en Av. Araucarias.',
    folio: 'BAC-2025-1842',
    at: '2025-06-15T14:15:00Z',
    readBy: [],
  },
  {
    id: 'review-initial',
    role: 'citizen',
    recipient: demoIds.citizen,
    title: 'Tu incidente está en revisión',
    message: 'El municipio revisa la luminaria de Calle Zamora.',
    folio: 'LUM-2025-1839',
    at: '2025-06-14T17:10:00Z',
    readBy: [],
  },
  {
    id: 'worker-initial',
    role: 'worker',
    recipient: demoIds.worker,
    title: 'Nueva orden de trabajo',
    message: 'Tu cuadrilla tiene una reparación asignada en Av. Araucarias.',
    orderId: 'OT-2025-0392',
    at: '2025-06-14T17:00:00Z',
    readBy: [],
  },
  {
    id: 'municipal-initial',
    role: 'municipal',
    title: 'Reporte pendiente de revisión',
    message: 'Consulta el estado de la luminaria de Calle Zamora.',
    folio: 'LUM-2025-1839',
    at: '2025-06-14T16:00:00Z',
    readBy: [],
  },
]
export const demoZones: Zone[] = [
  {
    id: 'Z-01',
    title: 'Av. Lázaro Cárdenas',
    municipality: 'Xalapa',
    center: [-96.905, 19.552],
    count: 32,
    radius: 480,
    priority: 'Alta',
  },
  {
    id: 'Z-02',
    title: 'Centro Histórico',
    municipality: 'Xalapa',
    center: [-96.9226, 19.5285],
    count: 18,
    radius: 350,
    priority: 'Alta',
  },
  {
    id: 'Z-03',
    title: 'Indeco Ánimas',
    municipality: 'Xalapa',
    center: [-96.8906, 19.5318],
    count: 11,
    radius: 320,
    priority: 'Media',
  },
  {
    id: 'Z-04',
    title: 'Centro de Coatepec',
    municipality: 'Coatepec',
    center: [-96.9613, 19.452],
    count: 9,
    radius: 320,
    priority: 'Media',
  },
]
export const demoSettings: Record<Municipality, MunicipalSettings> = {
  Xalapa: {
    department: 'Dirección de Obras Públicas',
    email: 'obras-xalapa@example.test',
    alerts: true,
  },
  Coatepec: {
    department: 'Dirección de Obras Públicas',
    email: 'obras-coatepec@example.test',
    alerts: true,
  },
}
