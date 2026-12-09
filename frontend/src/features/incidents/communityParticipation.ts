export function isCommunityIncidentPath(path: string | undefined): boolean {
  return typeof path === 'string' && /^\/incidentes\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(path)
}

export function confirmationState(value: { isOpen: boolean; isAuthor: boolean; confirmedByMe: boolean }, reportAuthor = false) {
  if (reportAuthor || value.isAuthor) return 'author'
  if (!value.isOpen) return 'closed'
  if (value.confirmedByMe) return 'confirmed'
  return 'available'
}
