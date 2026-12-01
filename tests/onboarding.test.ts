import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ONBOARDING_LIMITS, audienceMatches, compareAppVersions, describeAudience, onboardingAudienceOf, onboardingKindOf, parseAppVersion, validateOnboardingAudience, onboardingKeyFrom, starterSteps, validateOnboardingOptions, validateOnboardingStyle, validateOnboardingSteps
} from '../shared/onboarding'

describe('onboarding flows', () => {
  test('a step can carry a video, which alone is enough to not be empty', () => {
    const { steps, errors } = validateOnboardingSteps([{ videoUrl: 'https://cdn.test/a.mp4' }, { title: 'x', videoUrl: 'ftp://x' }])
    expect(steps[0]!.videoUrl).toBe('https://cdn.test/a.mp4')
    expect(errors).toEqual(['Step 2: videoUrl must be an http(s) URL'])
  })

  test('app versions parse, compare by number and ignore a build suffix', () => {
    expect(parseAppVersion('0.8.6')).toEqual([0, 8, 6])
    expect(parseAppVersion('0.8.6 (412)')).toEqual([0, 8, 6])
    expect(parseAppVersion('1.2-beta')).toEqual([1, 2])
    expect(parseAppVersion('v1')).toBeNull()
    expect(parseAppVersion('')).toBeNull()
    expect(compareAppVersions([0, 10], [0, 9, 9])).toBe(1)
    expect(compareAppVersions([1, 2], [1, 2, 0])).toBe(0)
  })

  test('an audience matches when any rule does, and no rules match every version', () => {
    const rules = (versions: unknown[]) => validateOnboardingAudience({ versions }).audience
    expect(audienceMatches({ versions: [] }, 'anything')).toBe(true)
    expect(audienceMatches(rules([{ op: 'eq', version: '0.8.6' }]), '0.8.6')).toBe(true)
    expect(audienceMatches(rules([{ op: 'eq', version: '0.8.6' }]), '0.8.7')).toBe(false)
    expect(audienceMatches(rules([{ op: 'gte', version: '0.8' }]), '0.10.0')).toBe(true)
    expect(audienceMatches(rules([{ op: 'gt', version: '0.8.6' }]), '0.8.6')).toBe(false)
    expect(audienceMatches(rules([{ op: 'lt', version: '1' }]), '0.99')).toBe(true)
    expect(audienceMatches(rules([{ op: 'lte', version: '0.8.5' }]), '0.8.6')).toBe(false)
    const range = rules([{ op: 'between', version: '0.8.0', to: '0.8.9' }, { op: 'eq', version: '1.0' }])
    expect(['0.8.0', '0.8.5', '0.8.9', '1.0.0'].map(v => audienceMatches(range, v))).toEqual([true, true, true, true])
    expect(['0.7.9', '0.9', 'nope'].map(v => audienceMatches(range, v))).toEqual([false, false, false])
    expect(describeAudience(range)).toBe('0.8.0 to 0.8.9, 1.0')
  })

  test('audiences refuse bad rules without applying them, and saved ones read back as they are', () => {
    expect(validateOnboardingAudience({ versions: [{ op: 'near', version: '1' }] }).errors[0]).toContain('op is one of')
    expect(validateOnboardingAudience({ versions: [{ op: 'eq', version: 'one' }] }).errors[0]).toContain('like 0.8.6')
    expect(validateOnboardingAudience({ versions: [{ op: 'between', version: '2', to: '1' }] }).errors[0]).toContain('is above')
    expect(validateOnboardingAudience({ versions: 'x' }).errors).toEqual(['audience.versions must be a list'])
    expect(validateOnboardingAudience({ versions: Array.from({ length: ONBOARDING_LIMITS.versionRules + 1 }, () => ({ op: 'eq', version: '1' })) }).errors[0]).toContain('at most')
    expect(validateOnboardingAudience({ versions: [{ op: 'gte', version: '0.8', to: '9' }] }).audience).toEqual({ versions: [{ op: 'gte', version: '0.8', to: '' }] })
    expect(onboardingAudienceOf(undefined)).toEqual({ versions: [] })
    expect(onboardingKindOf('whats-new')).toBe('whats-new')
    expect(onboardingKindOf(undefined)).toBe('onboarding')
  })

  test('steps are cleaned, keep unique ids and refuse empty or oversized ones', () => {
    const { steps, errors } = validateOnboardingSteps([
      { id: 'a', title: '  Hello ', body: 'World', imageUrl: 'https://cdn.test/a.png' },
      { id: 'a', title: 'Second' },
      { title: '', body: '' }
    ])
    expect(steps[0]).toEqual({ id: 'a', title: 'Hello', body: 'World', imageUrl: 'https://cdn.test/a.png', imageAlt: '', videoUrl: '', buttonLabel: '', pricingTable: '' })
    expect(steps[1]!.id).not.toBe('a')
    expect(errors).toEqual(['Step 3 is empty'])

    expect(validateOnboardingSteps([{ title: 'x', imageUrl: 'javascript:alert(1)' }]).errors).toEqual(['Step 1: imageUrl must be an http(s) URL'])
    expect(validateOnboardingSteps([{ title: 'x'.repeat(ONBOARDING_LIMITS.title + 1) }]).errors[0]).toContain('up to')
    expect(validateOnboardingSteps(Array.from({ length: ONBOARDING_LIMITS.steps + 1 }, () => ({ title: 'x' }))).errors[0]).toContain(`at most ${ONBOARDING_LIMITS.steps}`)
    expect(validateOnboardingSteps('nope').errors).toEqual(['steps must be a list'])
  })

  test('style and options merge onto their base and report bad values without applying them', () => {
    const base = validateOnboardingStyle({}).style
    const { style, errors } = validateOnboardingStyle({ accent: '#FF0066', radius: 40, font: 'comic' }, base)
    expect(style.accent).toBe('#ff0066')
    expect(style.radius).toBe(base.radius)
    expect(style.font).toBe(base.font)
    expect(errors).toHaveLength(2)
    expect(validateOnboardingStyle({ background: '' }).errors).toEqual([])
    expect(validateOnboardingOptions({ progress: 'dots', skippable: false }).options).toEqual({ progress: 'dots', skippable: false })
    expect(validateOnboardingOptions({ progress: 'wheel' }).errors).toHaveLength(1)
  })

  test('keys come from names, and a new flow starts with three valid steps', () => {
    expect(onboardingKeyFrom('Welcome tour!')).toBe('welcome-tour')
    expect(onboardingKeyFrom('Été 2026')).toBe('ete-2026')
    expect(onboardingKeyFrom('***')).toBe('welcome')
    const steps = starterSteps('Acme')
    expect(steps).toHaveLength(3)
    expect(validateOnboardingSteps(steps).errors).toEqual([])
    expect(steps[0]!.title).toBe('Welcome to Acme')
  })

  test('the web script is MIT, has no dependencies and parses', () => {
    const source = readFileSync(join(import.meta.dir, '../public/onboarding.js'), 'utf8')
    expect(source.startsWith('/* SPDX-License-Identifier: MIT')).toBe(true)
    expect(source).not.toMatch(/\bimport\s|require\(/)
    expect(() => new Function(source)).not.toThrow()
  })

  test('the web script reports who finished or skipped with the identity token, best effort', () => {
    const source = readFileSync(join(import.meta.dir, '../public/onboarding.js'), 'utf8')
    // data-token or init({ token }), a string or a function; one POST to the flow's /complete with the token as a bearer.
    expect(source).toContain("token: attr('token')")
    expect(source).toContain("typeof given === 'function' ? given() : given")
    expect(source).toContain("'/complete'")
    expect(source).toContain("authorization: 'Bearer ' + token")
    expect(source).toContain("result === 'complete' ? 'completed' : 'skipped'")
    // A failed or missing report changes nothing for the visitor: every path ends in a catch, and it runs after the outcome is remembered.
    expect(source).toMatch(/\.catch\(function \(\) \{\}\)\s*\} catch \(e\) \{\}/)
    expect(source.indexOf("store(seenKey(), { version")).toBeLessThan(source.lastIndexOf('report(flow, result)'))
  })
})
