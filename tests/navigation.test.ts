// Ticket 03: where people land, which pages are public, and safe return paths after sign-in.
import { describe, expect, it } from 'vitest'
import { homeFor, isPublicPath, safeReturnPath } from '../src/lib/navigation'

describe('safeReturnPath', () => {
  it('keeps a path on this site, with its query and hash', () => {
    expect(safeReturnPath('/declarations?status=pending#top')).toBe('/declarations?status=pending#top')
    expect(safeReturnPath('/users/abc')).toBe('/users/abc')
  })

  it('refuses anything that could leave the site', () => {
    for (const bad of [
      '//evil.example', '/\\evil.example', '\\\\evil.example', 'https://evil.example', 'javascript:alert(1)',
      'evil.example', '/%0a/evil.example', '/\t/evil.example', '', undefined, 42, `/${'a'.repeat(2001)}`,
    ]) {
      const result = safeReturnPath(bad)
      expect(result === null || result.startsWith('/') && !result.startsWith('//'), String(bad)).toBe(true)
      if (typeof bad === 'string' && /evil|javascript/.test(bad)) {
        expect(result === null || !/^\/\/|^[a-z]+:/i.test(result), bad).toBe(true)
      }
    }
    expect(safeReturnPath('//evil.example')).toBeNull()
    expect(safeReturnPath('/\\evil.example')).toBeNull()
    expect(safeReturnPath('https://evil.example')).toBeNull()
    expect(safeReturnPath('/\t/evil.example')).toBeNull()
  })

  it('refuses paths that only become another site once dot segments are resolved (review finding 2)', () => {
    for (const bad of ['/.//evil.example', '/..//evil.example/x', '/a/..//evil.example', '/././/evil.example', '/%2e//evil.example']) {
      const result = safeReturnPath(bad)
      expect(result === null || !result.startsWith('//'), bad).toBe(true)
    }
    expect(safeReturnPath('/.//evil.example')).toBeNull()
    expect(safeReturnPath('/a/..//evil.example')).toBeNull()
    // Harmless dot segments still resolve to a normal path.
    expect(safeReturnPath('/a/../home')).toBe('/home')
  })

  it("doesn't send people back to a public page such as sign-in", () => {
    expect(safeReturnPath('/sign-in')).toBeNull()
    expect(safeReturnPath('/reset-password?token=x')).toBeNull()
  })
})

describe('isPublicPath', () => {
  it('leaves only sign-in, reset, speak up, invite and the API open', () => {
    for (const p of ['/sign-in', '/reset-password', '/speak-up', '/speak-up/check', '/invite', '/api/health', '/api/auth/get-session']) {
      expect(isPublicPath(p), p).toBe(true)
    }
    for (const p of ['/', '/home', '/users', '/declarations/register', '/sign-in-elsewhere', '/speak-upx', '/audit', '/profile', '/api/reports', '/api/authx']) {
      expect(isPublicPath(p), p).toBe(false)
    }
  })
})

describe('homeFor', () => {
  it("sends each role to its own home, and the most specific role wins", () => {
    expect(homeFor(['staff'])).toBe('/home/staff')
    expect(homeFor(['staff', 'line_manager'])).toBe('/home')
    expect(homeFor(['staff', 'compliance_officer'])).toBe('/home/compliance')
    expect(homeFor(['staff', 'investigator'])).toBe('/home/investigator')
    expect(homeFor(['staff', 'top_management'])).toBe('/dashboard')
    expect(homeFor(['admin', 'staff'])).toBe('/home/admin')
    expect(homeFor([])).toBe('/profile')
  })
})
