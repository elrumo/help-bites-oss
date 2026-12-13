import type { LeadFieldType } from '#shared/leadForms'

/** A lead form field's icon, in the editor and the results. */
export const LEAD_FIELD_ICONS: Record<LeadFieldType, string> = {
  email: 'i-lucide-at-sign', name: 'i-lucide-user', text: 'i-lucide-type', textarea: 'i-lucide-align-left', number: 'i-lucide-hash',
  url: 'i-lucide-link', phone: 'i-lucide-phone', select: 'i-lucide-list', multiselect: 'i-lucide-list-checks', checkbox: 'i-lucide-square-check', rating: 'i-lucide-star', file: 'i-lucide-paperclip'
}
