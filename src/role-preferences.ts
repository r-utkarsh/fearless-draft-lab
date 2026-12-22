import { createContext } from 'react'
import { ROLES, type Role } from '../cli/fearless/ledger.ts'

const storageKey = 'fearless-player-roles'
export type RolePreferences = Record<string, Role | ''>

export const RolePreferencesContext = createContext<{
  roles: RolePreferences
  saveRoles: (changes: RolePreferences) => void
}>({ roles: {}, saveRoles: () => {} })

export function roleKey(teamId: string, playerId: string) {
  return JSON.stringify([teamId, playerId])
}

export function readRolePreferences(): RolePreferences {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {}
    return Object.fromEntries(Object.entries(saved).filter(([, role]) => role === '' || ROLES.some((valid) => valid === role)))
  } catch {
    return {}
  }
}

export function storeRolePreferences(roles: RolePreferences) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(roles))
  } catch {
    // Role choices still work in the open workspace when storage is unavailable.
  }
}
